import "server-only";
import { unstable_cache } from "next/cache";
import { and, count, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { messages, viewers } from "@/lib/db/schema";
import {
  buildRetentionTable,
  type CohortActivity,
  type CohortSize,
  type RetentionTable,
} from "@/lib/analytics/retention";

/**
 * Zuschauer-Retention nach Wochenkohorten.
 *
 * Eine Kohorte ist die Woche der ersten aufgezeichneten Nachricht
 * (`users.first_seen_at`). Die Wiederkehr wird an den Nachrichten gemessen.
 *
 * Der Zeitraum ist bewusst nicht der übliche `ResolvedRange`, sondern eine
 * Anzahl Wochen: Kohortenanalyse braucht ganze Wochen ab Montag, ein frei
 * gewählter Zeitraum würde die erste und letzte Kohorte anschneiden und die
 * Quoten verfälschen.
 */

/** Obergrenze, damit die Abfrage über `messages` beherrschbar bleibt. */
export const MAX_COHORT_WEEKS = 12;
export const DEFAULT_COHORT_WEEKS = 8;

/** Montag der Woche, in die `column` fällt – als `YYYY-MM-DD`. */
function weekStart(column: ReturnType<typeof sql>) {
  return sql<string>`DATE(DATE_SUB(${column}, INTERVAL WEEKDAY(${column}) DAY))`;
}

export interface RetentionSummary {
  table: RetentionTable;
  /** Erstchatter im betrachteten Zeitraum insgesamt. */
  newViewers: number;
  /** Davon in einer späteren Woche wieder aktiv. */
  returning: number;
  /** Anteil in Prozent, auf eine Stelle gerundet. */
  returnRate: number;
}

async function loadRetention(weeks: number): Promise<RetentionSummary> {
  const span = Math.min(Math.max(weeks, 2), MAX_COHORT_WEEKS);

  // Beginn der Kohortenbetrachtung: Montag vor `span` Wochen.
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (span - 1) * 7);

  const end = new Date();

  const firstSeenWeek = weekStart(sql`${viewers.firstSeenAt}`);

  const [sizeRows, activityRows] = await Promise.all([
    db
      .select({ cohort: firstSeenWeek, viewers: count() })
      .from(viewers)
      .where(and(gte(viewers.firstSeenAt, start), lte(viewers.firstSeenAt, end)))
      .groupBy(firstSeenWeek),

    // Der Join geht über den Primärschlüssel von `users`; eingegrenzt wird
    // zuerst über den Zeitraum, für den es auf beiden Tabellen einen Index gibt.
    db
      .select({
        cohort: firstSeenWeek,
        offset: sql<number>`FLOOR(DATEDIFF(${messages.receivedAt}, ${viewers.firstSeenAt}) / 7)`.mapWith(Number),
        viewers: sql<number>`COUNT(DISTINCT ${messages.userId})`.mapWith(Number),
      })
      .from(messages)
      .innerJoin(viewers, eq(viewers.userId, messages.userId))
      .where(
        and(
          gte(viewers.firstSeenAt, start),
          lte(viewers.firstSeenAt, end),
          gte(messages.receivedAt, start),
          lte(messages.receivedAt, end),
        ),
      )
      .groupBy(firstSeenWeek, sql`FLOOR(DATEDIFF(${messages.receivedAt}, ${viewers.firstSeenAt}) / 7)`),
  ]);

  const sizes: CohortSize[] = sizeRows.map((row) => ({ cohort: row.cohort, viewers: row.viewers }));
  const activity: CohortActivity[] = activityRows.map((row) => ({
    cohort: row.cohort,
    offset: row.offset,
    viewers: row.viewers,
  }));

  const table = buildRetentionTable(sizes, activity, span - 1);

  const newViewers = sizes.reduce((sum, entry) => sum + entry.viewers, 0);

  // Wiederkehrer = in mindestens einer Woche nach der Startwoche aktiv.
  // Die Zahl je Kohorte ist die höchste Einzelwoche, nicht deren Summe:
  // Sonst zählt derselbe Zuschauer in jeder Woche erneut mit.
  const returning = table.rows.reduce((sum, row) => {
    const later = row.cells.slice(1).map((cell) => cell.viewers);
    return sum + (later.length > 0 ? Math.max(...later) : 0);
  }, 0);

  return {
    table,
    newViewers,
    returning,
    returnRate: newViewers > 0 ? Math.round((returning / newViewers) * 1000) / 10 : 0,
  };
}

export function getRetention(weeks = DEFAULT_COHORT_WEEKS): Promise<RetentionSummary> {
  return unstable_cache(async () => loadRetention(weeks), ["retention", String(weeks)], { revalidate: 900 })();
}
