import "server-only";
import { unstable_cache } from "next/cache";
import { and, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages, moderationActions } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import { buildHeatmap, type HeatmapCell, type HeatmapGrid } from "@/lib/analytics/heatmap";
import type { ResolvedRange } from "@/lib/range";

/**
 * Aktivität nach Wochentag und Stunde.
 *
 * Die Gruppierung übernimmt MySQL: `WEEKDAY()` liefert 0 für Montag, was der
 * Reihenfolge in `analytics/heatmap.ts` entspricht. Das Auffüllen des Rasters
 * passiert dort und nicht hier – so bleibt die Rechnung ohne Datenbank prüfbar.
 */

export type HeatmapMetric = "messages" | "moderation";

export interface HeatmapFilters {
  range: ResolvedRange;
  /** UUIDs des gewählten Channels; leer = alle. */
  channelUuids?: string[];
  metric: HeatmapMetric;
}

async function loadCells(filters: HeatmapFilters): Promise<HeatmapCell[]> {
  const table = filters.metric === "moderation" ? moderationActions : messages;
  const column = filters.metric === "moderation" ? moderationActions.occurredAt : messages.receivedAt;
  const channelColumn = filters.metric === "moderation" ? moderationActions.channelUuid : messages.channelUuid;

  const conditions: SQL[] = [inRange(column, filters.range)];
  if (filters.channelUuids?.length) conditions.push(inArray(channelColumn, filters.channelUuids));

  const rows = await db
    .select({
      weekday: sql<number>`WEEKDAY(${column})`.mapWith(Number),
      hour: sql<number>`HOUR(${column})`.mapWith(Number),
      total: sql<number>`COUNT(*)`.mapWith(Number),
    })
    .from(table)
    .where(and(...conditions))
    .groupBy(sql`WEEKDAY(${column})`, sql`HOUR(${column})`);

  return rows;
}

/**
 * Gecachte Fassung.
 *
 * Die Gruppierung geht über den gesamten Zeitraum und kann nicht über einen
 * Index abgekürzt werden – bei 30 Tagen ist das eine spürbare Abfrage. Der
 * kurze Cache macht das Blättern zwischen Kennzahl und Channel erträglich.
 */
export function getHeatmap(filters: HeatmapFilters): Promise<HeatmapGrid> {
  const key = [
    filters.metric,
    filters.range.fromDate,
    filters.range.toDate,
    filters.channelUuids?.join(",") ?? "all",
  ].join(":");

  return unstable_cache(
    async () => buildHeatmap(await loadCells(filters)),
    ["heatmap", key],
    { revalidate: 300 },
  )();
}
