import "server-only";
import { unstable_cache } from "next/cache";
import { and, count, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { events, messages, moderationActions } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import type { ResolvedRange } from "@/lib/range";

/**
 * Kennzahlen eines Channels für den direkten Vergleich zweier Channels.
 *
 * Bewusst dieselben Kennzahlen wie im Dashboard, nur je Channel: Der Vergleich
 * soll die Frage "welcher läuft besser" beantworten, ohne dass jemand zwei
 * Detailseiten nebeneinander legt und Zahlen abschreibt.
 */

export interface ChannelComparison {
  uuid: string;
  name: string;
  messages: number;
  uniqueChatters: number;
  /** Nachrichten je aktivem Chatter – ein Mass für die Beteiligung. */
  messagesPerChatter: number;
  newChatters: number;
  events: number;
  subs: number;
  bits: number;
  moderationActions: number;
  bans: number;
  /** Moderationsfälle je 1000 Nachrichten – macht Channels vergleichbar. */
  moderationPerThousand: number;
  /** Verlauf für das Diagramm. */
  timeline: Array<{ bucket: string; messages: number }>;
}

const SUB_EVENT_TYPES = ["subscription", "resub", "subgift", "submysterygift"];

async function loadChannel(
  uuid: string,
  name: string,
  uuids: string[],
  range: ResolvedRange,
): Promise<ChannelComparison> {
  const hourly = range.hourly;
  const format = hourly ? "%Y-%m-%d %H:00:00" : "%Y-%m-%d";

  const [messageRow, eventRow, moderationRow, timelineRows] = await Promise.all([
    db
      .select({
        total: count(),
        uniqueChatters: sql<number>`COUNT(DISTINCT ${messages.userId})`.mapWith(Number),
        bits: sql<number>`COALESCE(SUM(${messages.bits}), 0)`.mapWith(Number),
        newChatters: sql<number>`COALESCE(SUM(${messages.isFirstMessage}), 0)`.mapWith(Number),
      })
      .from(messages)
      .where(and(inArray(messages.channelUuid, uuids), inRange(messages.receivedAt, range))),

    db
      .select({
        total: count(),
        subs: sql<number>`COALESCE(SUM(CASE WHEN ${inArray(events.eventType, SUB_EVENT_TYPES)} THEN 1 ELSE 0 END), 0)`.mapWith(
          Number,
        ),
      })
      .from(events)
      .where(and(inArray(events.channelUuid, uuids), inRange(events.occurredAt, range))),

    db
      .select({
        total: count(),
        bans: sql<number>`COALESCE(SUM(CASE WHEN ${moderationActions.action} = 'ban' THEN 1 ELSE 0 END), 0)`.mapWith(
          Number,
        ),
      })
      .from(moderationActions)
      .where(and(inArray(moderationActions.channelUuid, uuids), inRange(moderationActions.occurredAt, range))),

    db
      .select({
        bucket: sql<string>`DATE_FORMAT(${messages.receivedAt}, ${format})`,
        total: sql<number>`COUNT(*)`.mapWith(Number),
      })
      .from(messages)
      .where(and(inArray(messages.channelUuid, uuids), inRange(messages.receivedAt, range)))
      .groupBy(sql`DATE_FORMAT(${messages.receivedAt}, ${format})`)
      .orderBy(sql`DATE_FORMAT(${messages.receivedAt}, ${format})`),
  ]);

  const total = messageRow[0]?.total ?? 0;
  const chatters = messageRow[0]?.uniqueChatters ?? 0;
  const moderationTotal = moderationRow[0]?.total ?? 0;

  return {
    uuid,
    name,
    messages: total,
    uniqueChatters: chatters,
    messagesPerChatter: chatters > 0 ? Math.round((total / chatters) * 10) / 10 : 0,
    newChatters: messageRow[0]?.newChatters ?? 0,
    events: eventRow[0]?.total ?? 0,
    subs: eventRow[0]?.subs ?? 0,
    bits: messageRow[0]?.bits ?? 0,
    moderationActions: moderationTotal,
    bans: moderationRow[0]?.bans ?? 0,
    moderationPerThousand: total > 0 ? Math.round((moderationTotal / total) * 1000 * 10) / 10 : 0,
    timeline: timelineRows.map((row) => ({ bucket: row.bucket, messages: row.total })),
  };
}

export interface CompareInput {
  uuid: string;
  name: string;
  /** Alle UUIDs dieser Twitch-ID – ein Channel kann mehrere haben. */
  uuids: string[];
}

/**
 * Lädt beide Seiten des Vergleichs parallel.
 *
 * Die Zeitachsen werden anschliessend zusammengeführt, damit beide Kurven im
 * selben Diagramm dieselben Stützstellen haben – sonst verschieben sich die
 * Linien gegeneinander, sobald ein Channel an einem Tag stumm war.
 */
export async function compareChannels(
  left: CompareInput,
  right: CompareInput,
  range: ResolvedRange,
): Promise<{
  left: ChannelComparison;
  right: ChannelComparison;
  timeline: Array<{ bucket: string; left: number; right: number }>;
}> {
  const key = [left.uuid, right.uuid, range.fromDate, range.toDate].join(":");

  return unstable_cache(
    async () => {
      const [leftData, rightData] = await Promise.all([
        loadChannel(left.uuid, left.name, left.uuids, range),
        loadChannel(right.uuid, right.name, right.uuids, range),
      ]);

      const buckets = [
        ...new Set([...leftData.timeline.map((p) => p.bucket), ...rightData.timeline.map((p) => p.bucket)]),
      ].sort();

      const leftMap = new Map(leftData.timeline.map((p) => [p.bucket, p.messages]));
      const rightMap = new Map(rightData.timeline.map((p) => [p.bucket, p.messages]));

      const timeline = buckets.map((bucket) => ({
        bucket,
        left: leftMap.get(bucket) ?? 0,
        right: rightMap.get(bucket) ?? 0,
      }));

      return { left: leftData, right: rightData, timeline };
    },
    ["channel-compare", key],
    { revalidate: 120 },
  )();
}
