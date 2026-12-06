/**
 * Erkennung von Spam- und Bot-Mustern im Chat.
 *
 * Die Erkennung arbeitet mit Signalen, die sich aus den aufgezeichneten
 * Nachrichten ableiten lassen – ohne externe Dienste und ohne Sprachmodell.
 * Kein Signal allein ist ein Beweis: Ein Emote-Spammer wiederholt sich auch,
 * ein Zuschauer schreibt in vielen Channels. Auffällig wird erst die
 * Kombination, deshalb summiert die Bewertung mehrere Merkmale.
 *
 * Bewusst frei von Datenbankabhängigkeiten, damit die Schwellwerte ohne
 * Datenbank prüfbar bleiben.
 */

export interface SpamSignals {
  /** Nachrichten des Zuschauers im Zeitraum. */
  messages: number;
  /** Verschiedene Texte darunter – kleiner Wert bedeutet Wiederholung. */
  distinctContents: number;
  /** Channels, in denen derselbe Text auftauchte. */
  channelsWithSameContent: number;
  /** Nachrichten, die als erste Nachricht des Zuschauers im Channel galten. */
  firstMessages: number;
  /** Nachrichten mit einem Link. */
  messagesWithLink: number;
  /** Kürzester Abstand zwischen zwei Nachrichten in Sekunden, null bei nur einer. */
  minGapSeconds: number | null;
}

export type SpamLevel = "none" | "suspicious" | "likely";

export interface SpamAssessment {
  score: number;
  level: SpamLevel;
  reasons: string[];
}

/**
 * Ab wie vielen Nachrichten die Auswertung überhaupt etwas aussagt.
 *
 * Darunter ist jedes Verhältnis Zufall: Wer zwei Nachrichten schreibt und beide
 * gleich, hat eine Wiederholungsquote von 100 %.
 */
export const MIN_MESSAGES_FOR_ASSESSMENT = 5;

export const SPAM_WEIGHTS = {
  /** Anteil wiederholter Texte über dem Schwellwert. */
  repetition: 40,
  /** Derselbe Text in mehreren Channels – das stärkste Einzelsignal. */
  crossChannel: 25,
  /** Hoher Anteil an Links. */
  links: 20,
  /** Nachrichten im Sekundentakt. */
  burst: 20,
  /** Fast nur Erstnachrichten: typisch für Wegwerfkonten. */
  firstMessageRatio: 15,
} as const;

/** Ab dieser Wiederholungsquote gilt der Text als auffällig wiederholt. */
const REPETITION_THRESHOLD = 0.5;
/** Ab diesem Linkanteil wird es auffällig. */
const LINK_THRESHOLD = 0.5;
/** Kürzer als das schreibt kaum jemand von Hand zwei Nachrichten. */
const BURST_SECONDS = 2;

function ratio(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return part / whole;
}

function percent(value: number): number {
  return Math.round(value * 100);
}

/**
 * Bewertet die Signale eines Zuschauers.
 *
 * Unterhalb von `MIN_MESSAGES_FOR_ASSESSMENT` gibt es bewusst null Punkte
 * statt eines schwachen Verdachts – eine Liste voller Zufallstreffer wäre
 * für die Moderation wertlos.
 */
export function assessSpam(signals: SpamSignals): SpamAssessment {
  if (signals.messages < MIN_MESSAGES_FOR_ASSESSMENT) {
    return { score: 0, level: "none", reasons: [] };
  }

  const reasons: string[] = [];
  let score = 0;

  // Wiederholung: 10 Nachrichten mit 2 verschiedenen Texten = 0,8.
  const repetition = 1 - ratio(signals.distinctContents, signals.messages);
  if (repetition >= REPETITION_THRESHOLD) {
    // Linear ab dem Schwellwert, damit knappe Fälle nicht so schwer wiegen
    // wie ein Konto, das zwanzigmal exakt dasselbe schreibt.
    const above = (repetition - REPETITION_THRESHOLD) / (1 - REPETITION_THRESHOLD);
    score += Math.round(SPAM_WEIGHTS.repetition * above);
    reasons.push(`${percent(repetition)} % wiederholter Text`);
  }

  if (signals.channelsWithSameContent > 1) {
    score += SPAM_WEIGHTS.crossChannel * (signals.channelsWithSameContent - 1);
    reasons.push(`gleicher Text in ${signals.channelsWithSameContent} Channels`);
  }

  const linkRatio = ratio(signals.messagesWithLink, signals.messages);
  if (linkRatio >= LINK_THRESHOLD) {
    score += SPAM_WEIGHTS.links;
    reasons.push(`${percent(linkRatio)} % mit Link`);
  }

  if (signals.minGapSeconds !== null && signals.minGapSeconds <= BURST_SECONDS) {
    score += SPAM_WEIGHTS.burst;
    reasons.push(`Nachrichten im Abstand von ${signals.minGapSeconds} s`);
  }

  const firstRatio = ratio(signals.firstMessages, signals.messages);
  if (firstRatio >= 0.8) {
    score += SPAM_WEIGHTS.firstMessageRatio;
    reasons.push("fast nur Erstnachrichten");
  }

  return { score, level: levelFor(score), reasons };
}

function levelFor(score: number): SpamLevel {
  if (score < 25) return "none";
  if (score < 60) return "suspicious";
  return "likely";
}

export const SPAM_LEVEL_LABELS: Record<SpamLevel, string> = {
  none: "unauffällig",
  suspicious: "verdächtig",
  likely: "sehr wahrscheinlich Spam",
};

export const SPAM_LEVEL_BADGES: Record<SpamLevel, "muted" | "warning" | "destructive"> = {
  none: "muted",
  suspicious: "warning",
  likely: "destructive",
};

/**
 * Erkennt Links in einem Chattext.
 *
 * Absichtlich grosszügig: Twitch-Spam schreibt selten `https://` aus, sondern
 * `bit.ly/xyz` oder `gift-nitro .com`. Ein paar falsche Treffer sind hier
 * besser als ein übersehener Verteiler, weil das Signal nur mitzählt und
 * allein nichts auslöst.
 *
 * Die Endungen stehen bewusst als Liste statt als allgemeines Muster
 * `\.[a-z]{2,}`: Letzteres würde "z.B" und "u.a" mitnehmen und damit jeden
 * zweiten deutschen Satz als Link melden.
 */
const LINK_TLDS = "com|net|org|ru|xyz|gift|link|io|de|ly|gg|tv|co|me|info|top|shop|club|site|online";

export const LINK_PATTERN = new RegExp(
  `(https?://|www\\.|\\b[a-z0-9][a-z0-9-]*\\s?\\.\\s?(?:${LINK_TLDS})\\b)`,
  "i",
);

export function containsLink(content: string): boolean {
  return LINK_PATTERN.test(content);
}
