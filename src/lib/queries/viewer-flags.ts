import "server-only";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminViewerFlags } from "@/lib/db/schema";

/**
 * Markierungen an Zuschauern.
 *
 * Die zulässigen Werte und deren Darstellung stehen in `lib/viewer-flags.ts`;
 * hier liegt nur der Datenzugriff.
 */

export interface ViewerFlagEntry {
  id: number;
  flag: string;
  note: string | null;
  createdByName: string | null;
  createdAt: Date;
}

export async function getViewerFlags(userId: string): Promise<ViewerFlagEntry[]> {
  return db
    .select({
      id: adminViewerFlags.id,
      flag: adminViewerFlags.flag,
      note: adminViewerFlags.note,
      createdByName: adminViewerFlags.createdByName,
      createdAt: adminViewerFlags.createdAt,
    })
    .from(adminViewerFlags)
    .where(eq(adminViewerFlags.viewerUserId, userId))
    .orderBy(desc(adminViewerFlags.createdAt));
}

/**
 * Markierungen für mehrere Zuschauer auf einmal.
 *
 * Für Listen gedacht: Eine Abfrage je Zeile wäre bei fünfzig Einträgen
 * fünfzig Wege zur Datenbank.
 */
export async function getViewerFlagMap(userIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (userIds.length === 0) return map;

  const rows = await db
    .select({ userId: adminViewerFlags.viewerUserId, flag: adminViewerFlags.flag })
    .from(adminViewerFlags)
    .where(inArray(adminViewerFlags.viewerUserId, userIds));

  for (const row of rows) {
    map.set(row.userId, [...(map.get(row.userId) ?? []), row.flag]);
  }

  return map;
}

export interface FlaggedViewer {
  userId: string;
  userName: string;
  flag: string;
  note: string | null;
  createdByName: string | null;
  createdAt: Date;
}

/** Alle markierten Zuschauer, optional auf eine Art eingegrenzt. */
export async function listFlaggedViewers(flag?: string): Promise<FlaggedViewer[]> {
  const query = db
    .select({
      userId: adminViewerFlags.viewerUserId,
      userName: adminViewerFlags.viewerUserName,
      flag: adminViewerFlags.flag,
      note: adminViewerFlags.note,
      createdByName: adminViewerFlags.createdByName,
      createdAt: adminViewerFlags.createdAt,
    })
    .from(adminViewerFlags)
    .orderBy(desc(adminViewerFlags.createdAt));

  return flag ? query.where(eq(adminViewerFlags.flag, flag)) : query;
}

/** Anzahl je Markierung – für die Kacheln über der Liste. */
export async function countViewerFlags(): Promise<Map<string, number>> {
  const rows = await db
    .select({ flag: adminViewerFlags.flag, total: sql<number>`COUNT(*)`.mapWith(Number) })
    .from(adminViewerFlags)
    .groupBy(adminViewerFlags.flag);

  return new Map(rows.map((row) => [row.flag, row.total]));
}
