/** Mehr Ansichten pro Account lassen die Seitenleiste unuebersichtlich werden. */
export const MAX_SAVED_VIEWS = 15;

const MAX_HREF_LENGTH = 300;
const MAX_NAME_LENGTH = 80;

/** Erlaubte Zeichen: Pfad, danach optional Suchparameter. */
const HREF_PATTERN = /^\/[A-Za-z0-9\-._~%/]*(\?[A-Za-z0-9\-._~%!$&'()*+,;=:@/?]*)?$/;

/**
 * Prueft eine zu speichernde Adresse und gibt sie bereinigt zurueck, sonst `null`.
 *
 * Erlaubt sind nur Pfade innerhalb des Panels mit optionalen Suchparametern.
 * Abgelehnt werden fremde Adressen (`//host`, `https://...`), Backslashes,
 * Steuerzeichen, Leerraum und Fragmente - die Liste wird in Links ausgegeben
 * und darf nirgendwohin ausserhalb des Panels fuehren.
 */
export function normalizeSavedViewHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;

  const href = raw.trim();
  if (href.length === 0 || href.length > MAX_HREF_LENGTH) return null;
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  if (!HREF_PATTERN.test(href)) return null;
  if (href.split("?")[0]!.split("/").includes("..")) return null;

  return href;
}

/** Kuerzt den Namen und faellt auf den Ersatz zurueck, wenn er leer ist. */
export function normalizeSavedViewName(raw: unknown, fallback: string): string {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  const chosen = name || fallback;
  return chosen.length > MAX_NAME_LENGTH ? `${chosen.slice(0, MAX_NAME_LENGTH - 1)}…` : chosen;
}
