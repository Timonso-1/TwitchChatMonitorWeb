import "server-only";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { events } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import type { ResolvedRange } from "@/lib/range";

/**
 * Raid-Beziehungen zwischen Channels.
 *
 * Ein Raid-Event steht im Ziel-Channel: `channel_name` ist der Empfänger,
 * `user_name` der raidende Channel und `viewer_count` die mitgebrachten
 * Zuschauer. Daraus lässt sich ablesen, wer wen unterstützt – und welche
 * Verbindung dem eigenen Channel tatsächlich Publikum bringt.
 */

export interface RaidEdge {
  /** Raidender Channel (steht im Event als user_name). */
  from: string;
  fromUserId: string | null;
  /** Empfangender Channel. */
  to: string;
  toChannelUuid: string;
  raids: number;
  viewers: number;
  /** Durchschnittlich mitgebrachte Zuschauer, gerundet. */
  averageViewers: number;
  lastRaidAt: Date;
}

export interface RaidPartner {
  name: string;
  raids: number;
  viewers: number;
}

export interface RaidReport {
  edges: RaidEdge[];
  totals: { raids: number; viewers: number; partners: number };
  /** Wer uns am meisten gebracht hat. */
  topIncoming: RaidPartner[];
  /** Welche Channels am meisten empfangen haben. */
  topReceivers: RaidPartner[];
}

function raidFilters(range: ResolvedRange, channelUuids?: string[]): SQL[] {
  const conditions: SQL[] = [eq(events.eventType, "raid"), inRange(events.occurredAt, range)];
  if (channelUuids?.length) conditions.push(inArray(events.channelUuid, channelUuids));
  return conditions;
}

/** Obergrenze der Kantenliste – darüber wird die Darstellung unlesbar. */
const MAX_EDGES = 60;

export async function getRaidReport(range: ResolvedRange, channelUuids?: string[]): Promise<RaidReport> {
  const where = and(...raidFilters(range, channelUuids));

  const rows = await db
    .select({
      from: events.userName,
      fromUserId: events.userId,
      to: events.channelName,
      toChannelUuid: events.channelUuid,
      raids: sql<number>`COUNT(*)`.mapWith(Number),
      // viewer_count kann fehlen, wenn Twitch die Zahl nicht mitgeliefert hat.
      viewers: sql<number>`COALESCE(SUM(${events.viewerCount}), 0)`.mapWith(Number),
      lastRaidAt: sql<Date>`MAX(${events.occurredAt})`,
    })
    .from(events)
    .where(where)
    .groupBy(events.userName, events.userId, events.channelName, events.channelUuid)
    .orderBy(desc(sql`SUM(COALESCE(${events.viewerCount}, 0))`), desc(sql`COUNT(*)`))
    .limit(MAX_EDGES);

  const edges: RaidEdge[] = rows.map((row) => ({
    from: row.from ?? "unbekannt",
    fromUserId: row.fromUserId,
    to: row.to,
    toChannelUuid: row.toChannelUuid,
    raids: row.raids,
    viewers: row.viewers,
    averageViewers: row.raids > 0 ? Math.round(row.viewers / row.raids) : 0,
    lastRaidAt: new Date(row.lastRaidAt),
  }));

  // Die Ranglisten aus den geladenen Kanten aufbauen statt zwei weitere
  // Gruppierungen zu fahren: Bei MAX_EDGES Zeilen ist das im Speicher billiger
  // als ein zusätzlicher Weg zur Datenbank.
  const incoming = new Map<string, RaidPartner>();
  const receivers = new Map<string, RaidPartner>();

  for (const edge of edges) {
    const source = incoming.get(edge.from) ?? { name: edge.from, raids: 0, viewers: 0 };
    source.raids += edge.raids;
    source.viewers += edge.viewers;
    incoming.set(edge.from, source);

    const target = receivers.get(edge.to) ?? { name: edge.to, raids: 0, viewers: 0 };
    target.raids += edge.raids;
    target.viewers += edge.viewers;
    receivers.set(edge.to, target);
  }

  const byViewers = (a: RaidPartner, b: RaidPartner) => b.viewers - a.viewers || b.raids - a.raids;

  return {
    edges,
    totals: {
      raids: edges.reduce((sum, edge) => sum + edge.raids, 0),
      viewers: edges.reduce((sum, edge) => sum + edge.viewers, 0),
      partners: incoming.size,
    },
    topIncoming: [...incoming.values()].sort(byViewers).slice(0, 8),
    topReceivers: [...receivers.values()].sort(byViewers).slice(0, 8),
  };
}
