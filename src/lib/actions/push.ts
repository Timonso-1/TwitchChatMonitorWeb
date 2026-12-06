"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { assertPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { adminPushSubscriptions } from "@/lib/db/schema";
import { MAX_SUBSCRIPTIONS_PER_USER, parsePushSubscription } from "@/lib/push";
import { getVapidConfig, hashEndpoint, sendPush } from "@/lib/push-server";
import { errorState, successState, type ActionState } from "./types";

/**
 * Registriert den Browser fuer Benachrichtigungen.
 *
 * Nimmt die Anmeldung als JSON entgegen (`PushSubscription.toJSON()`) und
 * prueft sie vollstaendig neu - der Browser ist nicht vertrauenswuerdig, und der
 * Server sendet spaeter an die Adresse darin.
 */
export async function subscribePushAction(subscriptionJson: string): Promise<ActionState> {
  const session = await assertPermission(PERMISSIONS.WATCHLIST_VIEW);
  if (!getVapidConfig()) return errorState("Browser-Benachrichtigungen sind nicht eingerichtet.");

  let parsed;
  try {
    parsed = parsePushSubscription(JSON.parse(subscriptionJson));
  } catch {
    parsed = null;
  }
  if (!parsed) return errorState("Die Anmeldung des Browsers ist ungültig.");

  const endpointHash = hashEndpoint(parsed.endpoint);

  const [existing] = await db
    .select({ id: adminPushSubscriptions.id, userUuid: adminPushSubscriptions.userUuid })
    .from(adminPushSubscriptions)
    .where(eq(adminPushSubscriptions.endpointHash, endpointHash))
    .limit(1);

  // Ein Browser gehoert immer genau einem Account: Meldet sich ein anderer
  // Nutzer im selben Browser an, wechselt die Anmeldung zu ihm.
  if (existing) {
    await db.delete(adminPushSubscriptions).where(eq(adminPushSubscriptions.id, existing.id));
  } else {
    const [total] = await db
      .select({ value: count() })
      .from(adminPushSubscriptions)
      .where(eq(adminPushSubscriptions.userUuid, session.userUuid));
    if ((total?.value ?? 0) >= MAX_SUBSCRIPTIONS_PER_USER) {
      return errorState(`Es sind höchstens ${MAX_SUBSCRIPTIONS_PER_USER} Browser möglich. Entferne zuerst einen.`);
    }
  }

  const userAgent = (await headers()).get("user-agent")?.slice(0, 255) ?? null;

  await db.insert(adminPushSubscriptions).values({
    userUuid: session.userUuid,
    endpointHash,
    endpoint: parsed.endpoint,
    p256dh: parsed.p256dh,
    auth: parsed.auth,
    userAgent,
    createdAt: new Date(),
  });

  revalidatePath("/profile");
  return successState("Benachrichtigungen sind aktiv.");
}

/** Entfernt die Anmeldung dieses Browsers (nur die eigene). */
export async function unsubscribePushAction(endpoint: string): Promise<ActionState> {
  const session = await assertPermission(PERMISSIONS.WATCHLIST_VIEW);

  await db
    .delete(adminPushSubscriptions)
    .where(
      and(
        eq(adminPushSubscriptions.userUuid, session.userUuid),
        eq(adminPushSubscriptions.endpointHash, hashEndpoint(String(endpoint))),
      ),
    );

  revalidatePath("/profile");
  return successState("Benachrichtigungen sind aus.");
}

/** Schickt eine Testmeldung an alle eigenen Browser. */
export async function sendTestPushAction(): Promise<ActionState> {
  const session = await assertPermission(PERMISSIONS.WATCHLIST_VIEW);
  if (!getVapidConfig()) return errorState("Browser-Benachrichtigungen sind nicht eingerichtet.");

  const own = await db
    .select()
    .from(adminPushSubscriptions)
    .where(eq(adminPushSubscriptions.userUuid, session.userUuid));

  if (own.length === 0) return errorState("Für diesen Account ist noch kein Browser angemeldet.");

  const results = await Promise.all(
    own.map((row) =>
      sendPush(row, { title: "TwitchPanel", body: "Testmeldung: Benachrichtigungen funktionieren.", url: "/inbox" }),
    ),
  );

  const delivered = results.filter((result) => result.ok).length;
  return delivered > 0
    ? successState(`Testmeldung an ${delivered} Browser gesendet.`)
    : errorState("Die Testmeldung konnte nicht zugestellt werden.");
}
