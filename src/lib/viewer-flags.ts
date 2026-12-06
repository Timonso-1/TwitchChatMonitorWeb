/**
 * Markierungen an Zuschauern.
 *
 * Ergänzt die Freitext-Notizen um einen filterbaren Zustand. Eine Notiz
 * beantwortet das Warum, eine Markierung das Was – und nur Letzteres lässt
 * sich in einer Liste als Spalte oder Filter sinnvoll verwenden.
 *
 * Bewusst ohne Server-Abhängigkeiten, damit Abzeichen und Auswahl auch in
 * Client-Komponenten aus derselben Quelle kommen.
 */

export interface ViewerFlagDefinition {
  value: string;
  label: string;
  description: string;
  /** Abzeichen-Variante aus `components/ui/badge`. */
  badge: "muted" | "success" | "warning" | "destructive";
  /** Lucide-Icon-Name, wird in der Anzeige aufgelöst. */
  icon: string;
}

export const VIEWER_FLAGS: readonly ViewerFlagDefinition[] = [
  {
    value: "watch",
    label: "Beobachten",
    description: "Fällt auf, ist aber noch kein Fall für Maßnahmen",
    badge: "warning",
    icon: "Eye",
  },
  {
    value: "trusted",
    label: "Vertraut",
    description: "Bekannter Stammzuschauer – Treffer sind meist harmlos",
    badge: "success",
    icon: "ShieldCheck",
  },
  {
    value: "blocked",
    label: "Gesperrt",
    description: "Soll in allen Channels nicht mehr auftauchen",
    badge: "destructive",
    icon: "Ban",
  },
] as const;

export type ViewerFlag = (typeof VIEWER_FLAGS)[number]["value"];

const FLAG_MAP = new Map(VIEWER_FLAGS.map((flag) => [flag.value, flag]));

export function isViewerFlag(value: string): boolean {
  return FLAG_MAP.has(value);
}

export function viewerFlagDefinition(value: string): ViewerFlagDefinition | null {
  return FLAG_MAP.get(value) ?? null;
}

export function viewerFlagLabel(value: string): string {
  return FLAG_MAP.get(value)?.label ?? value;
}

/**
 * Sortiert Markierungen in die Reihenfolge der Definition.
 *
 * Ohne feste Reihenfolge springen die Abzeichen je nach Einfügereihenfolge,
 * was in einer Liste unruhig aussieht.
 */
export function sortViewerFlags(flags: readonly string[]): string[] {
  const order = new Map(VIEWER_FLAGS.map((flag, index) => [flag.value, index]));
  return [...flags].sort((a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99));
}
