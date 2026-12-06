/**
 * Alarmziele für Wortfilter-Treffer.
 *
 * Enthält die Regeln, nach denen ein Treffer an ein Ziel geht, sowie die
 * Nutzlast für allgemeine Webhooks. Discord-Nachrichten baut `lib/discord.ts`.
 *
 * Bewusst ohne Server- und Datenbankabhängigkeiten: Die Frage "geht dieser
 * Treffer an dieses Ziel?" ist der Kern der Funktion und soll ohne Datenbank
 * prüfbar bleiben.
 */

export const ALERT_KINDS = [
  { value: "discord", label: "Discord-Webhook", hint: "Formatierte Einbettung mit Links ins Panel" },
  { value: "webhook", label: "Allgemeiner Webhook", hint: "Schlichtes JSON an eine beliebige Adresse" },
] as const;

export type AlertKind = (typeof ALERT_KINDS)[number]["value"];

/**
 * Rangfolge der Stufen. Ein Ziel mit Schwelle "warning" bekommt auch
 * kritische Treffer – deshalb ein Vergleich statt Gleichheit.
 */
const SEVERITY_RANK: Record<string, number> = {
  info: 0,
  warning: 1,
  critical: 2,
};

export function severityRank(severity: string): number {
  return SEVERITY_RANK[severity] ?? 0;
}

/** Höchste Stufe einer Trefferliste – die entscheidet über den Versand. */
export function highestSeverity(severities: readonly string[]): string {
  let best = "info";
  for (const severity of severities) {
    if (severityRank(severity) > severityRank(best)) best = severity;
  }
  return best;
}

/** Die Eigenschaften eines Ziels, die für die Zustellentscheidung zählen. */
export interface AlertTargetRule {
  active: boolean;
  minSeverity: string;
  /** Nur Treffer aus diesem Channel; null = alle. */
  channelUuid: string | null;
}

export interface AlertCandidate {
  channelUuid: string;
  /** Stufen aller getroffenen Begriffe dieser Nachricht. */
  severities: readonly string[];
}

/**
 * Entscheidet, ob ein Treffer an ein Ziel geht.
 *
 * Drei Bedingungen, alle notwendig: Das Ziel ist aktiv, der Treffer erreicht
 * die Schwelle, und der Channel passt.
 */
export function shouldDeliver(target: AlertTargetRule, candidate: AlertCandidate): boolean {
  if (!target.active) return false;
  if (target.channelUuid && target.channelUuid !== candidate.channelUuid) return false;

  return severityRank(highestSeverity(candidate.severities)) >= severityRank(target.minSeverity);
}

export interface GenericAlertPayload {
  event: "watchlist.hit";
  severity: string;
  terms: string[];
  channel: { uuid: string; name: string };
  viewer: { userId: string; userName: string; displayName: string | null };
  message: { content: string; receivedAt: string };
  panelUrl: string | null;
}

/**
 * Nutzlast für einen allgemeinen Webhook.
 *
 * Bewusst rohe Werte statt formatiertem Text: Wer diese Schnittstelle nutzt,
 * baut sich die Darstellung selbst und braucht die Felder einzeln.
 */
export function buildGenericAlertPayload(
  hit: {
    channelUuid: string;
    channelName: string;
    userId: string;
    userName: string;
    displayName: string | null;
    content: string;
    receivedAt: Date;
    terms: string[];
    severity: string;
  },
  appUrl?: string,
): GenericAlertPayload {
  const base = appUrl?.replace(/\/$/, "");

  return {
    event: "watchlist.hit",
    severity: hit.severity,
    terms: hit.terms,
    channel: { uuid: hit.channelUuid, name: hit.channelName },
    viewer: { userId: hit.userId, userName: hit.userName, displayName: hit.displayName },
    message: { content: hit.content, receivedAt: hit.receivedAt.toISOString() },
    panelUrl: base ? `${base}/viewers/${encodeURIComponent(hit.userId)}` : null,
  };
}

/**
 * Prüft eine Webhook-Adresse.
 *
 * Nur HTTPS und keine eingebetteten Zugangsdaten: Die Adresse enthält bei
 * Discord bereits das Zugriffstoken und darf nicht im Klartext über HTTP
 * gehen. Die Prüfung läuft auch im Formular, damit ein Tippfehler auffällt,
 * bevor der erste Alarm ins Leere geht.
 */
export function isValidWebhookUrl(value: string): boolean {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;

  return true;
}
