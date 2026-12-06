import "server-only";
import { and, count, desc, gt, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { events, messages } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import { normalizeSubTier, type SubTier } from "@/lib/twitch";
import type { ResolvedRange } from "@/lib/range";

/**
 * Abos, Geschenk-Abos und Bits im Zeitraum.
 *
 * Bewusst als Stückzahlen und nicht als Geldbetrag: Was Twitch am Ende
 * auszahlt, hängt von Vertrag, Region und Abzügen ab und steht nirgends in
 * diesen Daten. Eine Euro-Angabe wäre erfunden.
 */

const SUB_EVENT_TYPES = ["subscription", "resub", "subgift", "submysterygift"];
const GIFT_EVENT_TYPES = ["subgift", "submysterygift"];

export interface RevenueTotals {
  subs: number;
  gifts: number;
  /** Abos ohne Geschenke – also selbst abgeschlossen. */
  ownSubs: number;
  bits: number;
  /** Zuschauer, die Bits gegeben haben. */
  cheerers: number;
  resubs: number;
}

export interface TierShare {
  tier: SubTier;
  label: string;
  count: number;
}

export interface RevenueRankEntry {
  userId: string | null;
  userName: string;
  value: number;
}

export interface RevenuePoint {
  bucket: string;
  subs: number;
  bits: number;
}

export interface RevenueReport {
  totals: RevenueTotals;
  tiers: TierShare[];
  topGifters: RevenueRankEntry[];
  topCheerers: RevenueRankEntry[];
  timeline: RevenuePoint[];
}

function eventFilters(range: ResolvedRange, channelUuids?: string[]): SQL[] {
  const conditions: SQL[] = [inRange(events.occurredAt, range)];
  if (channelUuids?.length) conditions.push(inArray(events.channelUuid, channelUuids));
  return conditions;
}

function messageFilters(range: ResolvedRange, channelUuids?: string[]): SQL[] {
  const conditions: SQL[] = [inRange(messages.receivedAt, range)];
  if (channelUuids?.length) conditions.push(inArray(messages.channelUuid, channelUuids));
  return conditions;
}

export async function getRevenueReport(range: ResolvedRange, channelUuids?: string[]): Promise<RevenueReport> {
  const eventWhere = and(...eventFilters(range, channelUuids));
  const messageWhere = and(...messageFilters(range, channelUuids));

  const format = range.hourly ? "%Y-%m-%d %H:00:00" : "%Y-%m-%d";

  const [subRow, tierRows, bitRow, gifterRows, cheererRows, subTimeline, bitTimeline] = await Promise.all([
    db
      .select({
        subs: sql<number>`COALESCE(SUM(CASE WHEN ${inArray(events.eventType, SUB_EVENT_TYPES)} THEN 1 ELSE 0 END), 0)`.mapWith(
          Number,
        ),
        // Geschenke zählen nach `gift_count`: Ein "submysterygift" ist eine
        // Zeile, steht aber für zehn oder hundert verschenkte Abos.
        gifts: sql<number>`COALESCE(SUM(CASE WHEN ${inArray(events.eventType, GIFT_EVENT_TYPES)} THEN COALESCE(${events.giftCount}, 1) ELSE 0 END), 0)`.mapWith(
          Number,
        ),
        resubs: sql<number>`COALESCE(SUM(CASE WHEN ${events.eventType} = 'resub' THEN 1 ELSE 0 END), 0)`.mapWith(
          Number,
        ),
      })
      .from(events)
      .where(eventWhere),

    db
      .select({ tier: events.subTier, total: count() })
      .from(events)
      .where(and(eventWhere, inArray(events.eventType, SUB_EVENT_TYPES), isNotNull(events.subTier)))
      .groupBy(events.subTier),

    db
      .select({
        bits: sql<number>`COALESCE(SUM(${messages.bits}), 0)`.mapWith(Number),
        cheerers: sql<number>`COUNT(DISTINCT ${messages.userId})`.mapWith(Number),
      })
      .from(messages)
      .where(and(messageWhere, gt(messages.bits, 0))),

    // Schenker stehen in `gifted_by_name`; eine User-ID liefert Twitch dort nicht.
    db
      .select({
        userName: events.giftedByName,
        value: sql<number>`COALESCE(SUM(COALESCE(${events.giftCount}, 1)), 0)`.mapWith(Number),
      })
      .from(events)
      .where(and(eventWhere, inArray(events.eventType, GIFT_EVENT_TYPES), isNotNull(events.giftedByName)))
      .groupBy(events.giftedByName)
      .orderBy(desc(sql`SUM(COALESCE(${events.giftCount}, 1))`))
      .limit(10),

    db
      .select({
        userId: messages.userId,
        userName: messages.userName,
        value: sql<number>`SUM(${messages.bits})`.mapWith(Number),
      })
      .from(messages)
      .where(and(messageWhere, gt(messages.bits, 0)))
      .groupBy(messages.userId, messages.userName)
      .orderBy(desc(sql`SUM(${messages.bits})`))
      .limit(10),

    db
      .select({
        bucket: sql<string>`DATE_FORMAT(${events.occurredAt}, ${format})`,
        total: sql<number>`COUNT(*)`.mapWith(Number),
      })
      .from(events)
      .where(and(eventWhere, inArray(events.eventType, SUB_EVENT_TYPES)))
      .groupBy(sql`DATE_FORMAT(${events.occurredAt}, ${format})`),

    db
      .select({
        bucket: sql<string>`DATE_FORMAT(${messages.receivedAt}, ${format})`,
        total: sql<number>`SUM(${messages.bits})`.mapWith(Number),
      })
      .from(messages)
      .where(and(messageWhere, gt(messages.bits, 0)))
      .groupBy(sql`DATE_FORMAT(${messages.receivedAt}, ${format})`),
  ]);

  // Twitch liefert die Stufe als Rohwert (1000/2000/3000/Prime); mehrere
  // Schreibweisen fallen über normalizeSubTier auf dieselbe Stufe zusammen.
  const tierCounts = new Map<SubTier, number>();
  for (const row of tierRows) {
    const tier = normalizeSubTier(row.tier);
    tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + row.total);
  }

  const TIER_LABELS: Record<SubTier, string> = {
    prime: "Prime",
    "1": "Tier 1",
    "2": "Tier 2",
    "3": "Tier 3",
    unknown: "Unbekannt",
  };

  const tiers: TierShare[] = [...tierCounts.entries()]
    .map(([tier, count]) => ({ tier, label: TIER_LABELS[tier], count }))
    .sort((a, b) => b.count - a.count);

  const subs = subRow[0]?.subs ?? 0;
  const gifts = subRow[0]?.gifts ?? 0;

  const subBuckets = new Map(subTimeline.map((row) => [row.bucket, row.total]));
  const bitBuckets = new Map(bitTimeline.map((row) => [row.bucket, row.total]));

  const timeline: RevenuePoint[] = [...new Set([...subBuckets.keys(), ...bitBuckets.keys()])]
    .sort()
    .map((bucket) => ({
      bucket,
      subs: subBuckets.get(bucket) ?? 0,
      bits: bitBuckets.get(bucket) ?? 0,
    }));

  return {
    totals: {
      subs,
      gifts,
      // Kann bei sehr vielen Massengeschenken rechnerisch negativ werden –
      // dann steht dahinter kein Eigenabo, sondern eine Zeile mit gift_count.
      ownSubs: Math.max(0, subs - gifts),
      bits: bitRow[0]?.bits ?? 0,
      cheerers: bitRow[0]?.cheerers ?? 0,
      resubs: subRow[0]?.resubs ?? 0,
    },
    tiers,
    topGifters: gifterRows.map((row) => ({ userId: null, userName: row.userName ?? "?", value: row.value })),
    topCheerers: cheererRows.map((row) => ({ userId: row.userId, userName: row.userName, value: row.value })),
    timeline,
  };
}
