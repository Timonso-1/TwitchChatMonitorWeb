import "server-only";
import { unstable_cache } from "next/cache";
import { and, desc, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminViewerFlags, messages } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import { MIN_MESSAGES_FOR_ASSESSMENT, assessSpam, type SpamAssessment, type SpamSignals } from "@/lib/spam";
import type { ResolvedRange } from "@/lib/range";

/**
 * Spam- und Bot-Verdachtsfälle.
 *
 * Zweistufig wie die Risikoliste: Erst grenzt eine Gruppierung die Kandidaten
 * auf auffällig wiederholende Konten ein, dann werden nur für diese die
 * teureren Signale bestimmt. Andernfalls müssten Linkanteil und Taktung für
 * jeden Zuschauer im Zeitraum berechnet werden.
 */

const MAX_CANDIDATES = 150;

/**
 * Ab diesem Anteil verschiedener Texte gilt ein Konto als unauffällig und
 * fliegt schon in der Vorauswahl heraus. Bewusst grosszügiger als der
 * Schwellwert der Bewertung, damit Grenzfälle noch geprüft werden.
 */
const DISTINCT_RATIO_CUTOFF = 0.7;

/**
 * Link-Erkennung in SQL.
 *
 * Muss zur Liste in `lib/spam.ts` passen. Bewusst als eigene Konstante und
 * nicht aus dem JavaScript-Muster abgeleitet: MySQL und JavaScript schreiben
 * reguläre Ausdrücke unterschiedlich, eine automatische Umwandlung wäre
 * fehleranfälliger als zwei bewusst gepflegte Muster.
 */
const SQL_LINK_PATTERN =
  "(https?://|www\\.|[a-z0-9][a-z0-9-]*[[:space:]]?\\.[[:space:]]?(com|net|org|ru|xyz|gift|link|io|de|ly|gg|tv|co|me|info|top|shop|club|site|online)([^a-z]|$))";

export interface SpamEntry {
  userId: string;
  userName: string;
  displayName: string | null;
  signals: SpamSignals;
  assessment: SpamAssessment;
  flags: string[];
  /** Häufigster Text des Kontos – macht den Verdacht nachvollziehbar. */
  sampleContent: string | null;
  channels: number;
  lastSeenAt: Date | null;
}

export interface SpamFilters {
  range: ResolvedRange;
  channelUuids?: string[];
  limit: number;
}

function baseConditions(filters: SpamFilters): SQL[] {
  const conditions: SQL[] = [inRange(messages.receivedAt, filters.range)];
  if (filters.channelUuids?.length) conditions.push(inArray(messages.channelUuid, filters.channelUuids));
  return conditions;
}

/**
 * Spam-Verdacht, kurz zwischengespeichert.
 *
 * Stufe 1 gruppiert alle Nachrichten des Zeitraums nach Konto und zaehlt
 * dabei verschiedene Texte - das ist die teuerste Abfrage des Panels und waechst
 * mit der Tabelle. Zwei Minuten Verzoegerung sind fuer eine Verdachtsliste
 * unerheblich. Der Zwischenspeicher haelt JSON, deshalb wird das Datum danach
 * wieder zu einem Datumsobjekt.
 */
export async function getSpamSuspects(filters: SpamFilters): Promise<SpamEntry[]> {
  const key = [
    filters.range.fromDate,
    filters.range.toDate,
    filters.channelUuids?.join(',') ?? 'all',
    filters.limit,
  ].join(':');

  const cached = await unstable_cache(() => loadSpamSuspects(filters), ['spam-suspects', key], {
    revalidate: 120,
  })();

  return cached.map((entry) => ({
    ...entry,
    lastSeenAt: entry.lastSeenAt ? new Date(entry.lastSeenAt) : null,
  }));
}

async function loadSpamSuspects(filters: SpamFilters): Promise<SpamEntry[]> {
  const where = and(...baseConditions(filters));

  // Stufe 1: Konten mit auffällig wenig verschiedenen Texten.
  const candidates = await db
    .select({
      userId: messages.userId,
      userName: messages.userName,
      displayName: sql<string | null>`MAX(${messages.displayName})`,
      total: sql<number>`COUNT(*)`.mapWith(Number),
      distinctContents: sql<number>`COUNT(DISTINCT ${messages.content})`.mapWith(Number),
      channels: sql<number>`COUNT(DISTINCT ${messages.channelUuid})`.mapWith(Number),
      firstMessages: sql<number>`COALESCE(SUM(${messages.isFirstMessage}), 0)`.mapWith(Number),
      withLink: sql<number>`COALESCE(SUM(${messages.content} REGEXP ${SQL_LINK_PATTERN}), 0)`.mapWith(Number),
      lastSeenAt: sql<Date>`MAX(${messages.receivedAt})`,
    })
    .from(messages)
    .where(where)
    .groupBy(messages.userId, messages.userName)
    .having(
      sql`COUNT(*) >= ${MIN_MESSAGES_FOR_ASSESSMENT} AND COUNT(DISTINCT ${messages.content}) <= COUNT(*) * ${DISTINCT_RATIO_CUTOFF}`,
    )
    .orderBy(desc(sql`COUNT(*)`))
    .limit(MAX_CANDIDATES);

  if (candidates.length === 0) return [];

  const userIds = candidates.map((row) => row.userId);

  const [gapRows, spreadRows, sampleRows, flagRows] = await Promise.all([
    // Kürzester Abstand zweier Nachrichten je Konto. LAG() gibt es in MySQL 8
    // und MariaDB 10.2+; ein Selbst-Join über dieselbe Datenmenge wäre um ein
    // Vielfaches teurer.
    db.execute(
      sql`SELECT user_id, MIN(gap) AS min_gap FROM (
            SELECT ${messages.userId} AS user_id,
                   TIMESTAMPDIFF(
                     SECOND,
                     LAG(${messages.receivedAt}) OVER (PARTITION BY ${messages.userId} ORDER BY ${messages.receivedAt}),
                     ${messages.receivedAt}
                   ) AS gap
            FROM ${messages}
            WHERE ${where} AND ${inArray(messages.userId, userIds)}
          ) AS gaps
          WHERE gap IS NOT NULL
          GROUP BY user_id`,
    ),

    // In wie vielen Channels derselbe Text auftauchte – das stärkste Signal.
    db.execute(
      sql`SELECT user_id, MAX(channel_count) AS channels FROM (
            SELECT ${messages.userId} AS user_id,
                   COUNT(DISTINCT ${messages.channelUuid}) AS channel_count
            FROM ${messages}
            WHERE ${where} AND ${inArray(messages.userId, userIds)}
            GROUP BY ${messages.userId}, ${messages.content}
          ) AS spread
          GROUP BY user_id`,
    ),

    // Häufigster Text je Konto als Beleg für die Anzeige.
    db.execute(
      sql`SELECT user_id, content FROM (
            SELECT ${messages.userId} AS user_id,
                   ${messages.content} AS content,
                   ROW_NUMBER() OVER (PARTITION BY ${messages.userId} ORDER BY COUNT(*) DESC) AS rank_in_user
            FROM ${messages}
            WHERE ${where} AND ${inArray(messages.userId, userIds)}
            GROUP BY ${messages.userId}, ${messages.content}
          ) AS ranked
          WHERE rank_in_user = 1`,
    ),

    db
      .select({ userId: adminViewerFlags.viewerUserId, flag: adminViewerFlags.flag })
      .from(adminViewerFlags)
      .where(inArray(adminViewerFlags.viewerUserId, userIds)),
  ]);

  const gapMap = toNumberMap(gapRows, "user_id", "min_gap");
  const spreadMap = toNumberMap(spreadRows, "user_id", "channels");
  const sampleMap = toStringMap(sampleRows, "user_id", "content");

  const flagMap = new Map<string, string[]>();
  for (const row of flagRows) {
    flagMap.set(row.userId, [...(flagMap.get(row.userId) ?? []), row.flag]);
  }

  const entries: SpamEntry[] = [];

  for (const candidate of candidates) {
    const signals: SpamSignals = {
      messages: candidate.total,
      distinctContents: candidate.distinctContents,
      channelsWithSameContent: spreadMap.get(candidate.userId) ?? 1,
      firstMessages: candidate.firstMessages,
      messagesWithLink: candidate.withLink,
      minGapSeconds: gapMap.get(candidate.userId) ?? null,
    };

    const assessment = assessSpam(signals);
    if (assessment.score === 0) continue;

    entries.push({
      userId: candidate.userId,
      userName: candidate.userName,
      displayName: candidate.displayName,
      signals,
      assessment,
      flags: flagMap.get(candidate.userId) ?? [],
      sampleContent: sampleMap.get(candidate.userId) ?? null,
      channels: candidate.channels,
      lastSeenAt: candidate.lastSeenAt ? new Date(candidate.lastSeenAt) : null,
    });
  }

  return entries.sort((a, b) => b.assessment.score - a.assessment.score).slice(0, filters.limit);
}

/**
 * `db.execute` liefert bei mysql2 ein Tupel aus Zeilen und Feldbeschreibung.
 * Die Umwandlung liegt hier, damit die Abfragen oben lesbar bleiben.
 */
function resultRows(result: unknown): Array<Record<string, unknown>> {
  const rows = Array.isArray(result) ? result[0] : result;
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
}

function toNumberMap(result: unknown, keyField: string, valueField: string): Map<string, number> {
  const map = new Map<string, number>();

  for (const row of resultRows(result)) {
    const key = row[keyField];
    const value = Number(row[valueField]);
    if (typeof key === "string" && Number.isFinite(value)) map.set(key, value);
  }

  return map;
}

function toStringMap(result: unknown, keyField: string, valueField: string): Map<string, string> {
  const map = new Map<string, string>();

  for (const row of resultRows(result)) {
    const key = row[keyField];
    const value = row[valueField];
    if (typeof key === "string" && typeof value === "string") map.set(key, value);
  }

  return map;
}
