/**
 * Regeln fuer "vertraute Geraete" - bewusst ohne Datenbank und ohne
 * `server-only`, damit die Formulare im Client dieselben Stufen und
 * Beschriftungen verwenden koennen wie der Server. Vorbild ist die
 * Aufteilung `password-policy.ts` (rein) neben `password.ts` (Server).
 *
 * Ausnahme: `trustedDeviceMaxDays`, `effectiveTrustDays` und
 * `availableTrustOptions` lesen `process.env` und duerfen deshalb nur
 * serverseitig aufgerufen werden. Die Formulare bekommen das Ergebnis
 * als Prop uebergeben.
 */

/** Waehlbare Stufen. 0 bedeutet: bei jeder Anmeldung nach 2FA fragen. */
export const TRUST_DAY_OPTIONS = [0, 7, 21, 30] as const;

export type TrustDays = (typeof TRUST_DAY_OPTIONS)[number];

const DEFAULT_MAX_DAYS = 30;

/**
 * Liest eine Stufe aus einer Formulareingabe.
 * Alles, was nicht exakt einer erlaubten Stufe entspricht, ergibt 0 -
 * im Zweifel wird gefragt.
 */
export function parseTrustDays(value: unknown): TrustDays {
  if (typeof value !== "string" && typeof value !== "number") return 0;

  const parsed = Number(value);
  return (TRUST_DAY_OPTIONS as readonly number[]).includes(parsed) ? (parsed as TrustDays) : 0;
}

/**
 * Systemweite Obergrenze aus `TRUSTED_DEVICE_MAX_DAYS`.
 * Fehlt sie, gelten 30 Tage. Ein unsinniger Wert schaltet die Funktion ab,
 * statt ihn zu raten.
 */
export function trustedDeviceMaxDays(): number {
  const raw = process.env.TRUSTED_DEVICE_MAX_DAYS;
  if (raw === undefined) return DEFAULT_MAX_DAYS;

  const parsed = Number(raw);
  if (raw.trim() === "" || !Number.isInteger(parsed) || parsed < 0) return 0;

  return parsed;
}

/** Was von der Wunschdauer eines Accounts tatsaechlich uebrig bleibt. */
export function effectiveTrustDays(userTrustDays: number): number {
  const max = trustedDeviceMaxDays();
  if (max <= 0 || !Number.isInteger(userTrustDays) || userTrustDays <= 0) return 0;

  return Math.min(userTrustDays, max);
}

/** Stufen, die unter der aktuellen Obergrenze angeboten werden duerfen. */
export function availableTrustOptions(): TrustDays[] {
  const max = trustedDeviceMaxDays();
  return TRUST_DAY_OPTIONS.filter((days) => days === 0 || days <= max);
}

export function trustDaysLabel(days: number): string {
  return days <= 0 ? "Bei jeder Anmeldung" : `${days} Tage`;
}

/** Ein Geraet gilt bis zur Sekunde vor `expiresAt`. */
export function isTrustStillValid(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() > now.getTime();
}
