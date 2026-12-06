import "server-only";
import { and, desc, eq, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import type { ResolvedRange } from "@/lib/range";

/**
 * Antwortverläufe im Chat.
 *
 * Twitch hängt an eine Antwort die `message_id` der Ursprungsnachricht
 * (`reply_to_message_id`). Der Bot schreibt das Feld seit jeher mit, das Panel
 * hat es bisher nicht ausgewertet – Antworten standen als lose Zeilen im
 * Verlauf, ohne erkennbaren Bezug.
 */

/** Wie weit von einer Antwort aus nach oben gesucht wird. */
const MAX_ROOT_HOPS = 20;
/** Wie viele Ebenen an Antworten geladen werden. */
const MAX_DEPTH = 6;
/** Obergrenze je Ebene – schützt vor einer Nachricht mit hunderten Antworten. */
const MAX_PER_LEVEL = 200;

export interface ThreadMessage {
  id: number;
  messageId: string;
  replyToMessageId: string | null;
  channelUuid: string;
  channelName: string;
  userId: string;
  userName: string;
  displayName: string | null;
  color: string | null;
  content: string;
  receivedAt: Date;
  /** Einrückungstiefe, 0 für die Ursprungsnachricht. */
  depth: number;
}

const MESSAGE_COLUMNS = {
  id: messages.id,
  messageId: messages.messageId,
  replyToMessageId: messages.replyToMessageId,
  channelUuid: messages.channelUuid,
  channelName: messages.channelName,
  userId: messages.userId,
  userName: messages.userName,
  displayName: messages.displayName,
  color: messages.color,
  content: messages.content,
  receivedAt: messages.receivedAt,
};

type MessageRow = {
  [K in keyof typeof MESSAGE_COLUMNS]: K extends "receivedAt"
    ? Date
    : K extends "id"
      ? number
      : K extends "replyToMessageId" | "displayName" | "color"
        ? string | null
        : string;
};

async function loadByMessageId(messageId: string): Promise<MessageRow | null> {
  const [row] = await db.select(MESSAGE_COLUMNS).from(messages).where(eq(messages.messageId, messageId)).limit(1);
  return (row as MessageRow) ?? null;
}

/**
 * Steigt von einer beliebigen Nachricht zur Ursprungsnachricht auf.
 *
 * Die Sprungzahl ist begrenzt, weil die Daten aus einer fremden Quelle stammen:
 * Ein Zyklus – etwa durch eine wiederverwendete `message_id` – würde sonst
 * endlos laufen. Bricht die Suche ab, gilt die zuletzt gefundene Nachricht als
 * Wurzel; der Verlauf ist dann unvollständig, aber brauchbar.
 */
async function findRoot(start: MessageRow): Promise<MessageRow> {
  let current = start;
  const seen = new Set<string>([current.messageId]);

  for (let hop = 0; hop < MAX_ROOT_HOPS; hop++) {
    const parentId = current.replyToMessageId;
    if (!parentId || seen.has(parentId)) break;

    const parent = await loadByMessageId(parentId);
    // Die Ursprungsnachricht kann älter sein als die Aufzeichnung.
    if (!parent) break;

    seen.add(parent.messageId);
    current = parent;
  }

  return current;
}

export interface Thread {
  root: ThreadMessage;
  /** Alle Antworten in zeitlicher Reihenfolge, mit Einrückungstiefe. */
  replies: ThreadMessage[];
  /** true, wenn die Ursprungsnachricht nicht mehr aufgezeichnet ist. */
  rootMissing: boolean;
  /** true, wenn wegen der Obergrenzen nicht alles geladen wurde. */
  truncated: boolean;
}

/**
 * Lädt den vollständigen Verlauf um eine Nachricht herum.
 *
 * Ebenenweise statt rekursiv je Nachricht: Eine Abfrage pro Tiefe statt einer
 * pro Antwort. Bei einem Verlauf mit fünfzig Antworten sind das sechs
 * Abfragen statt fünfzig.
 */
export async function getThread(messageId: string): Promise<Thread | null> {
  const start = await loadByMessageId(messageId);
  if (!start) return null;

  const root = await findRoot(start);
  const rootMissing = Boolean(root.replyToMessageId);

  const replies: ThreadMessage[] = [];
  const collected = new Set<string>([root.messageId]);

  let frontier = [root.messageId];
  let truncated = false;

  for (let depth = 1; depth <= MAX_DEPTH && frontier.length > 0; depth++) {
    const rows = (await db
      .select(MESSAGE_COLUMNS)
      .from(messages)
      .where(and(eq(messages.channelUuid, root.channelUuid), inArray(messages.replyToMessageId, frontier)))
      .orderBy(messages.receivedAt)
      .limit(MAX_PER_LEVEL + 1)) as MessageRow[];

    if (rows.length > MAX_PER_LEVEL) truncated = true;

    const level = rows.slice(0, MAX_PER_LEVEL).filter((row) => !collected.has(row.messageId));
    if (level.length === 0) break;

    for (const row of level) {
      collected.add(row.messageId);
      replies.push({ ...row, depth });
    }

    frontier = level.map((row) => row.messageId);

    if (depth === MAX_DEPTH && frontier.length > 0) truncated = true;
  }

  // Zeitliche Reihenfolge über alle Ebenen: So liest sich der Verlauf wie im
  // Chat. Die Tiefe bleibt als Einrückung erhalten.
  replies.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());

  return { root: { ...root, depth: 0 }, replies, rootMissing, truncated };
}

export interface ThreadSummary {
  messageId: string;
  channelUuid: string;
  channelName: string;
  userName: string;
  displayName: string | null;
  content: string;
  receivedAt: Date;
  replies: number;
  /** Verschiedene Zuschauer, die geantwortet haben. */
  participants: number;
  lastReplyAt: Date;
}

/**
 * Die meistbeantworteten Nachrichten eines Zeitraums.
 *
 * Gezählt werden direkte Antworten, nicht der gesamte Verlauf: Für Letzteres
 * bräuchte es eine rekursive Abfrage über `messages`, was den Aufwand nicht
 * rechtfertigt. Für die Frage "worüber wurde geredet" reicht die direkte Zahl.
 */
export async function getTopThreads(
  range: ResolvedRange,
  options: { channelUuids?: string[]; limit?: number } = {},
): Promise<ThreadSummary[]> {
  const conditions: SQL[] = [inRange(messages.receivedAt, range), isNotNull(messages.replyToMessageId)];
  if (options.channelUuids?.length) conditions.push(inArray(messages.channelUuid, options.channelUuids));

  const limit = options.limit ?? 25;

  const grouped = await db
    .select({
      parentId: messages.replyToMessageId,
      replies: sql<number>`COUNT(*)`.mapWith(Number),
      participants: sql<number>`COUNT(DISTINCT ${messages.userId})`.mapWith(Number),
      lastReplyAt: sql<Date>`MAX(${messages.receivedAt})`,
    })
    .from(messages)
    .where(and(...conditions))
    .groupBy(messages.replyToMessageId)
    .orderBy(desc(sql`COUNT(*)`))
    .limit(limit);

  const parentIds = grouped.map((row) => row.parentId).filter((id): id is string => Boolean(id));
  if (parentIds.length === 0) return [];

  const parents = (await db
    .select(MESSAGE_COLUMNS)
    .from(messages)
    .where(inArray(messages.messageId, parentIds))) as MessageRow[];

  const parentMap = new Map(parents.map((row) => [row.messageId, row]));

  return grouped.flatMap((row) => {
    const parent = row.parentId ? parentMap.get(row.parentId) : undefined;
    // Ohne die Ursprungsnachricht bliebe nur eine ID – für die Liste wertlos.
    if (!parent) return [];

    return [
      {
        messageId: parent.messageId,
        channelUuid: parent.channelUuid,
        channelName: parent.channelName,
        userName: parent.userName,
        displayName: parent.displayName,
        content: parent.content,
        receivedAt: parent.receivedAt,
        replies: row.replies,
        participants: row.participants,
        lastReplyAt: new Date(row.lastReplyAt),
      },
    ];
  });
}
