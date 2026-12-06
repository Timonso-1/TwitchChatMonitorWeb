/**
 * Bearbeitungsstatus eines Wortfilter-Treffers.
 *
 * "open" wird nie gespeichert: Ein Treffer ohne Eintrag ist offen, und das
 * Zuruecksetzen loescht den Eintrag.
 */
export const TRIAGE_STATUSES = [
  { value: "open", label: "Offen" },
  { value: "handled", label: "Bearbeitet" },
  { value: "ignored", label: "Ignoriert" },
] as const;

export type TriageStatus = (typeof TRIAGE_STATUSES)[number]["value"];

export function isTriageStatus(value: unknown): value is TriageStatus {
  return TRIAGE_STATUSES.some((status) => status.value === value);
}

export function triageLabel(status: string): string {
  return TRIAGE_STATUSES.find((entry) => entry.value === status)?.label ?? status;
}

/** Leere oder unbekannte Eingaben fallen auf "open" zurueck. */
export function normalizeTriageStatus(value: string | undefined | null): TriageStatus {
  return isTriageStatus(value) ? value : "open";
}
