/**
 * Risikobewertung einzelner Zuschauer.
 *
 * Abgrenzung zur Beobachtungsliste (`lib/queries/watchboard.ts`): Dort stehen
 * Zuschauer, die jemand aus dem Team von Hand vermerkt hat. Hier zählt
 * ausschliesslich, was die Daten selbst hergeben – Moderationsmassnahmen,
 * gelöschte Nachrichten, Wortfilter-Treffer und die Verbreitung über Channels.
 * Beide Listen beantworten damit verschiedene Fragen.
 *
 * Bewusst frei von Datenbankabhängigkeiten: Die Gewichtung ist der Kern der
 * Funktion und soll ohne Datenbank prüfbar bleiben.
 */

/** Rohwerte je Zuschauer, so wie sie die Abfrage zusammenträgt. */
export interface RiskSignals {
  /** Banns über alle Channels im Zeitraum. */
  bans: number;
  timeouts: number;
  /** Vom Bot protokollierte Löschungen einzelner Nachrichten. */
  deletedMessages: number;
  /** Treffer auf beobachtete Begriffe, nach Stufe getrennt. */
  criticalTermHits: number;
  warningTermHits: number;
  /** In wie vielen verschiedenen Channels es Massnahmen gab. */
  channelsWithActions: number;
  /** Kritische Notizen aus dem Team – zählen mit, dominieren aber nicht. */
  criticalNotes: number;
}

/**
 * Punktwerte je Auffälligkeit.
 *
 * Die Zahlen orientieren sich an der Beobachtungsliste, damit ein Bann in
 * beiden Ansichten gleich schwer wiegt und die Listen vergleichbar bleiben.
 */
export const RISK_WEIGHTS = {
  ban: 30,
  timeout: 8,
  deletedMessage: 4,
  criticalTermHit: 12,
  warningTermHit: 4,
  criticalNote: 25,
  /** Zuschlag je Channel über dem ersten – siehe `spreadBonus`. */
  channelSpread: 15,
} as const;

export type RiskLevel = "none" | "low" | "elevated" | "high";

export interface RiskAssessment {
  score: number;
  level: RiskLevel;
  /** Begründungen in absteigendem Gewicht, für die Anzeige neben dem Namen. */
  reasons: string[];
}

/**
 * Zuschlag für Auffälligkeiten in mehreren Channels.
 *
 * Wer in einem Channel aneckt, hat womöglich einen schlechten Tag. Wer in
 * dreien auffällt, ist das eigentliche Problem – deshalb zählt hier die
 * Verbreitung, nicht die blosse Menge.
 */
function spreadBonus(channelsWithActions: number): number {
  if (channelsWithActions <= 1) return 0;
  return (channelsWithActions - 1) * RISK_WEIGHTS.channelSpread;
}

function levelFor(score: number): RiskLevel {
  if (score <= 0) return "none";
  if (score < 30) return "low";
  if (score < 80) return "elevated";
  return "high";
}

export function assessRisk(signals: RiskSignals): RiskAssessment {
  const score =
    signals.bans * RISK_WEIGHTS.ban +
    signals.timeouts * RISK_WEIGHTS.timeout +
    signals.deletedMessages * RISK_WEIGHTS.deletedMessage +
    signals.criticalTermHits * RISK_WEIGHTS.criticalTermHit +
    signals.warningTermHits * RISK_WEIGHTS.warningTermHit +
    signals.criticalNotes * RISK_WEIGHTS.criticalNote +
    spreadBonus(signals.channelsWithActions);

  // Reihenfolge = Aussagekraft, nicht Reihenfolge im Objekt. Ein Bann steht
  // vor einem Timeout, auch wenn es zwanzig Timeouts sind.
  const reasons: string[] = [];

  if (signals.bans > 0) reasons.push(`${signals.bans}× gebannt`);
  if (signals.channelsWithActions > 1) reasons.push(`in ${signals.channelsWithActions} Channels auffällig`);
  if (signals.criticalNotes > 0) reasons.push(`${signals.criticalNotes}× kritische Notiz`);
  if (signals.criticalTermHits > 0) reasons.push(`${signals.criticalTermHits}× kritischer Begriff`);
  if (signals.timeouts > 0) reasons.push(`${signals.timeouts}× Timeout`);
  if (signals.deletedMessages > 0) reasons.push(`${signals.deletedMessages} Nachricht(en) gelöscht`);
  if (signals.warningTermHits > 0) reasons.push(`${signals.warningTermHits}× beobachteter Begriff`);

  return { score, level: levelFor(score), reasons };
}

export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  none: "unauffällig",
  low: "gering",
  elevated: "erhöht",
  high: "hoch",
};

/** Abzeichen-Variante je Stufe – die Namen stammen aus `components/ui/badge`. */
export const RISK_LEVEL_BADGES: Record<RiskLevel, "muted" | "warning" | "destructive"> = {
  none: "muted",
  low: "muted",
  elevated: "warning",
  high: "destructive",
};
