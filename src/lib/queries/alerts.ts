import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminAlertDeliveries, adminAlertTargets } from "@/lib/db/schema";

/**
 * Alarmziele und deren Zustellprotokoll.
 *
 * Die Entscheidungsregeln stehen in `lib/alert-targets.ts`, der Versand in
 * `lib/watchlist-alerts.ts`; hier liegt nur der Datenzugriff.
 */

export interface AlertTargetRow {
  id: number;
  name: string;
  kind: string;
  url: string;
  minSeverity: string;
  channelUuid: string | null;
  active: boolean;
  lastSentAt: Date | null;
  lastError: string | null;
  createdByName: string | null;
  createdAt: Date;
}

export async function listAlertTargets(): Promise<AlertTargetRow[]> {
  return db
    .select({
      id: adminAlertTargets.id,
      name: adminAlertTargets.name,
      kind: adminAlertTargets.kind,
      url: adminAlertTargets.url,
      minSeverity: adminAlertTargets.minSeverity,
      channelUuid: adminAlertTargets.channelUuid,
      active: adminAlertTargets.active,
      lastSentAt: adminAlertTargets.lastSentAt,
      lastError: adminAlertTargets.lastError,
      createdByName: adminAlertTargets.createdByName,
      createdAt: adminAlertTargets.createdAt,
    })
    .from(adminAlertTargets)
    .orderBy(desc(adminAlertTargets.active), adminAlertTargets.name);
}

export async function getAlertTarget(id: number): Promise<AlertTargetRow | null> {
  const [row] = await db
    .select({
      id: adminAlertTargets.id,
      name: adminAlertTargets.name,
      kind: adminAlertTargets.kind,
      url: adminAlertTargets.url,
      minSeverity: adminAlertTargets.minSeverity,
      channelUuid: adminAlertTargets.channelUuid,
      active: adminAlertTargets.active,
      lastSentAt: adminAlertTargets.lastSentAt,
      lastError: adminAlertTargets.lastError,
      createdByName: adminAlertTargets.createdByName,
      createdAt: adminAlertTargets.createdAt,
    })
    .from(adminAlertTargets)
    .where(eq(adminAlertTargets.id, id))
    .limit(1);

  return row ?? null;
}

export interface AlertDeliveryRow {
  id: number;
  targetId: number;
  targetName: string | null;
  channelName: string;
  userName: string;
  severity: string;
  terms: string;
  status: string;
  error: string | null;
  createdAt: Date;
}

/**
 * Die jüngsten Zustellungen.
 *
 * Beantwortet die Frage, die eine reine Konfigurationsseite offen lässt: Ist
 * überhaupt etwas rausgegangen, und wenn nein – woran ist es gescheitert?
 */
export async function listAlertDeliveries(limit = 50): Promise<AlertDeliveryRow[]> {
  return db
    .select({
      id: adminAlertDeliveries.id,
      targetId: adminAlertDeliveries.targetId,
      targetName: adminAlertTargets.name,
      channelName: adminAlertDeliveries.channelName,
      userName: adminAlertDeliveries.userName,
      severity: adminAlertDeliveries.severity,
      terms: adminAlertDeliveries.terms,
      status: adminAlertDeliveries.status,
      error: adminAlertDeliveries.error,
      createdAt: adminAlertDeliveries.createdAt,
    })
    .from(adminAlertDeliveries)
    .leftJoin(adminAlertTargets, eq(adminAlertTargets.id, adminAlertDeliveries.targetId))
    .orderBy(desc(adminAlertDeliveries.createdAt))
    .limit(limit);
}
