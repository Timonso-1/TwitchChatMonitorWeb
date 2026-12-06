import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { sendNotification } from "web-push";
import { db } from "@/lib/db";
import {
  adminPushSubscriptions,
  adminRolePermissions,
  adminUserRoles,
  adminUsers,
} from "@/lib/db/schema";
import { WILDCARD_PERMISSION, PERMISSIONS } from "@/lib/auth/permissions";
import { buildPushPayload, type PushHitSummary, type PushPayload } from "@/lib/push";

/** Pruefsumme des Endpunkts - eindeutiger Schluessel der Tabelle. */
export function hashEndpoint(endpoint: string): string {
  return createHash("sha256").update(endpoint, "utf8").digest("hex");
}

/** Ohne alle drei Variablen ist Web Push abgeschaltet; das Panel laeuft trotzdem. */
export function getVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null;
}

export async function sendPush(
  subscription: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
): Promise<{ ok: boolean; gone: boolean }> {
  const vapid = getVapidConfig();
  if (!vapid) return { ok: false, gone: false };

  try {
    await sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify(payload),
      {
        vapidDetails: { subject: vapid.subject, publicKey: vapid.publicKey, privateKey: vapid.privateKey },
        TTL: 60 * 60,
        urgency: "high",
        timeout: 5000,
      },
    );
    return { ok: true, gone: false };
  } catch (error) {
    // 404/410: Der Browser hat die Anmeldung widerrufen - dauerhaft entfernen.
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== 404 && status !== 410) {
      console.error("[push] Versand fehlgeschlagen:", status ?? (error instanceof Error ? error.message : error));
    }
    return { ok: false, gone: status === 404 || status === 410 };
  }
}

/**
 * Meldet einen kritischen Treffer an alle Browser von Accounts, die
 * Wortfilter-Treffer sehen duerfen.
 *
 * Die Berechtigung wird beim Versand geprueft und nicht nur bei der Anmeldung:
 * Wer inzwischen deaktiviert wurde oder die Rolle verloren hat, soll keine
 * Treffer mehr bekommen. Wirft nicht.
 */
export async function pushWatchlistHit(hit: PushHitSummary): Promise<void> {
  if (!getVapidConfig()) return;

  try {
    const subscriptions = await db.select().from(adminPushSubscriptions);
    if (subscriptions.length === 0) return;

    const userUuids = [...new Set(subscriptions.map((row) => row.userUuid))];

    const [active, permitted] = await Promise.all([
      db
        .select({ uuid: adminUsers.uuid })
        .from(adminUsers)
        .where(and(inArray(adminUsers.uuid, userUuids), eq(adminUsers.isActive, true))),
      db
        .selectDistinct({ uuid: adminUserRoles.userUuid })
        .from(adminUserRoles)
        .innerJoin(adminRolePermissions, eq(adminRolePermissions.roleUuid, adminUserRoles.roleUuid))
        .where(
          and(
            inArray(adminUserRoles.userUuid, userUuids),
            inArray(adminRolePermissions.permission, [WILDCARD_PERMISSION, PERMISSIONS.WATCHLIST_VIEW]),
          ),
        ),
    ]);

    const allowed = new Set(active.map((row) => row.uuid));
    const withRight = new Set(permitted.map((row) => row.uuid));
    const payload = buildPushPayload(hit);

    const results = await Promise.all(
      subscriptions
        .filter((row) => allowed.has(row.userUuid) && withRight.has(row.userUuid))
        .map(async (row) => ({ id: row.id, ...(await sendPush(row, payload)) })),
    );

    const gone = results.filter((result) => result.gone).map((result) => result.id);
    if (gone.length > 0) {
      await db.delete(adminPushSubscriptions).where(inArray(adminPushSubscriptions.id, gone));
    }
  } catch (error) {
    console.error("[push] Benachrichtigung fehlgeschlagen:", error);
  }
}
