/**
 * Reine Logik fuer Browser-Benachrichtigungen (Web Push), ohne Datenbank und
 * ohne Netzwerk, damit sie sich testen laesst.
 */

/** Ab dieser Stufe wird gepusht. Alles darunter bleibt Alarmzielen und der Trefferliste vorbehalten. */
export const PUSH_MIN_SEVERITY = "critical";

/** Mehr Geraete je Account sind kaum sinnvoll und begrenzen den Versand. */
export const MAX_SUBSCRIPTIONS_PER_USER = 5;

/**
 * Hosts der Push-Dienste der gaengigen Browser.
 *
 * Der Server schickt an die Adresse, die der Browser bei der Anmeldung
 * liefert. Ohne Einschraenkung koennte jeder angemeldete Account den Server
 * dazu bringen, POST-Anfragen an beliebige - auch interne - Adressen zu senden.
 */
const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com", // Chrome, Edge, Opera, Brave
  "push.services.mozilla.com", // Firefox
  "push.apple.com", // Safari
  "notify.windows.com", // Edge (aeltere Windows-Versionen)
];

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 1024) return false;

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }

  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;

  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/** Prueft die Anmeldung, wie `PushSubscription.toJSON()` sie liefert; gibt sonst `null`. */
export function parsePushSubscription(raw: unknown): PushSubscriptionInput | null {
  if (typeof raw !== "object" || raw === null) return null;

  const { endpoint, keys } = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof endpoint !== "string" || !isAllowedPushEndpoint(endpoint)) return null;

  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  // Oeffentlicher P-256-Schluessel: 65 Byte, Authentifizierungsgeheimnis: 16 Byte (base64url).
  if (typeof p256dh !== "string" || !BASE64URL.test(p256dh) || p256dh.length < 80 || p256dh.length > 100) return null;
  if (typeof auth !== "string" || !BASE64URL.test(auth) || auth.length < 20 || auth.length > 30) return null;

  return { endpoint, p256dh, auth };
}

export interface PushHitSummary {
  channelName: string;
  userName: string;
  displayName: string | null;
  terms: string[];
}

export interface PushPayload {
  title: string;
  body: string;
  /** Relativer Pfad, der beim Klick geoeffnet wird. */
  url: string;
}

/**
 * Text der Benachrichtigung.
 *
 * Enthaelt bewusst NICHT den Nachrichtentext: Benachrichtigungen erscheinen
 * auch auf gesperrten Bildschirmen, und der Wortlaut kann beleidigend oder
 * persoenlich sein. Wer ihn lesen will, oeffnet das Panel.
 */
export function buildPushPayload(hit: PushHitSummary): PushPayload {
  const who = hit.displayName ?? hit.userName;
  const terms = hit.terms.slice(0, 3).join(", ");
  const more = hit.terms.length > 3 ? ` +${hit.terms.length - 3}` : "";

  return {
    title: "Wortfilter: kritischer Treffer",
    body: `${who} in ${hit.channelName} – ${terms}${more}`.slice(0, 160),
    url: "/inbox",
  };
}
