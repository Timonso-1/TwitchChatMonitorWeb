import "server-only";
import { and, desc, eq, gt, lt, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { adminTrustedDevices } from "@/lib/db/schema";
import { randomToken, sha256 } from "./crypto";
import { effectiveTrustDays } from "./trust-policy";

/**
 * Vertraute Geraete: Ein Browser darf den zweiten Faktor fuer eine begrenzte
 * Zeit ueberspringen. Aufgebaut wie die Sessions - der Klartext-Token liegt
 * nur im Cookie, in der Datenbank steht sein SHA-256-Hash.
 *
 * Dieses Modul importiert bewusst nichts aus `session.ts`: die Abhaengigkeit
 * laeuft in die andere Richtung, damit `destroyAllSessionsForUser` den
 * Widerruf mit erledigen kann. IP und User-Agent kommen deshalb als
 * Parameter herein statt aus `getRequestContext`.
 */

export const TRUSTED_DEVICE_COOKIE_NAME = "tp_trusted_device";

const SECONDS_PER_DAY = 24 * 60 * 60;

export interface TrustedDeviceContext {
  ipAddress: string | null;
  userAgent: string | null;
}

export interface TrustedDeviceItem {
  id: number;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  /** true fuer den Browser, in dem die Liste gerade angezeigt wird. */
  isCurrent: boolean;
}

/** Hash des Trust-Cookies dieses Browsers, falls eines gesetzt ist. */
async function currentTokenHash(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
  return token ? sha256(token) : null;
}

export async function clearTrustedDeviceCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(TRUSTED_DEVICE_COOKIE_NAME);
}

/**
 * Darf dieser Browser den zweiten Faktor ueberspringen?
 *
 * Ein Treffer aktualisiert `last_used_at` fuer die Anzeige im Profil,
 * verlaengert aber bewusst nicht `expires_at`.
 */
export async function isDeviceTrusted(userUuid: string, userTrustDays: number): Promise<boolean> {
  // Steht die Regel auf "immer fragen" oder ist die Funktion systemweit aus,
  // wird ein noch vorhandenes Cookie schlicht ignoriert.
  if (effectiveTrustDays(userTrustDays) <= 0) return false;

  const tokenHash = await currentTokenHash();
  if (!tokenHash) return false;

  const now = new Date();

  const [row] = await db
    .select({ id: adminTrustedDevices.id })
    .from(adminTrustedDevices)
    .where(
      and(
        eq(adminTrustedDevices.tokenHash, tokenHash),
        // Die Bindung an den Account verhindert, dass ein Cookie fuer einen
        // anderen Nutzer gilt.
        eq(adminTrustedDevices.userUuid, userUuid),
        gt(adminTrustedDevices.expiresAt, now),
      ),
    )
    .limit(1);

  if (!row) return false;

  await db
    .update(adminTrustedDevices)
    .set({ lastUsedAt: now })
    .where(eq(adminTrustedDevices.id, row.id));

  return true;
}

/** Merkt sich den aktuellen Browser und setzt das Cookie. */
export async function rememberDevice(
  userUuid: string,
  userTrustDays: number,
  context: TrustedDeviceContext,
): Promise<void> {
  const days = effectiveTrustDays(userTrustDays);
  if (days <= 0) return;

  const token = randomToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + days * SECONDS_PER_DAY * 1000);

  await db.insert(adminTrustedDevices).values({
    userUuid,
    tokenHash: sha256(token),
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
    createdAt: now,
    lastUsedAt: now,
    expiresAt,
  });

  const cookieStore = await cookies();
  cookieStore.set(TRUSTED_DEVICE_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * SECONDS_PER_DAY,
  });
}

/**
 * Entzieht das Vertrauen. `keepCurrent` verschont den Browser, aus dem der
 * Aufruf kommt - passend zum eigenen Passwortwechsel, der die eigene Sitzung
 * ebenfalls bestehen laesst.
 *
 * Das Cookie wird hier nie geloescht: Bei einem Eingriff durch einen
 * Administrator gehoert das Cookie im Request einem anderen Menschen. Ein
 * verwaistes Cookie ist harmlos, weil die Zeile in der Datenbank fehlt.
 */
export async function revokeTrustedDevices(userUuid: string, keepCurrent = false): Promise<void> {
  const tokenHash = keepCurrent ? await currentTokenHash() : null;

  await db
    .delete(adminTrustedDevices)
    .where(
      tokenHash
        ? and(
            eq(adminTrustedDevices.userUuid, userUuid),
            ne(adminTrustedDevices.tokenHash, tokenHash),
          )
        : eq(adminTrustedDevices.userUuid, userUuid),
    );
}

/** Entzieht einem einzelnen Geraet das Vertrauen (Liste im Profil). */
export async function revokeTrustedDevice(userUuid: string, id: number): Promise<void> {
  await db
    .delete(adminTrustedDevices)
    .where(and(eq(adminTrustedDevices.id, id), eq(adminTrustedDevices.userUuid, userUuid)));
}

/** Gueltige Geraete eines Accounts, das aktuelle erkennbar markiert. */
export async function listTrustedDevices(userUuid: string): Promise<TrustedDeviceItem[]> {
  const tokenHash = await currentTokenHash();

  const rows = await db
    .select({
      id: adminTrustedDevices.id,
      tokenHash: adminTrustedDevices.tokenHash,
      ipAddress: adminTrustedDevices.ipAddress,
      userAgent: adminTrustedDevices.userAgent,
      createdAt: adminTrustedDevices.createdAt,
      lastUsedAt: adminTrustedDevices.lastUsedAt,
      expiresAt: adminTrustedDevices.expiresAt,
    })
    .from(adminTrustedDevices)
    .where(and(eq(adminTrustedDevices.userUuid, userUuid), gt(adminTrustedDevices.expiresAt, new Date())))
    .orderBy(desc(adminTrustedDevices.lastUsedAt));

  return rows.map(({ tokenHash: rowHash, ...row }) => ({
    ...row,
    isCurrent: rowHash === tokenHash,
  }));
}

/** Entfernt abgelaufene Geraete. Wird beim Login opportunistisch aufgerufen. */
export async function pruneExpiredTrustedDevices(): Promise<void> {
  await db.delete(adminTrustedDevices).where(lt(adminTrustedDevices.expiresAt, new Date()));
}
