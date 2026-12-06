/**
 * Aktivitäts-Heatmap: Wochentag × Stunde.
 *
 * Bewusst frei von Server- und Datenbankabhängigkeiten. Die Abfrage liefert nur
 * die belegten Zellen; das Auffüllen des Rasters, die Normierung und die
 * Spitzenwerte passieren hier und sind damit ohne Datenbank prüfbar.
 */

/** Wochentage in der Reihenfolge, die MySQLs WEEKDAY() liefert (0 = Montag). */
export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

export const HOURS_PER_DAY = 24;

/** Eine belegte Zelle, so wie sie aus der Gruppierung kommt. */
export interface HeatmapCell {
  /** 0 = Montag … 6 = Sonntag. */
  weekday: number;
  /** 0–23. */
  hour: number;
  total: number;
}

export interface HeatmapPeak {
  weekday: number;
  hour: number;
  total: number;
}

export interface HeatmapGrid {
  /** [weekday][hour], immer vollständig 7 × 24. */
  cells: number[][];
  /** Höchster Zellwert – Bezugsgröße für die Einfärbung. */
  max: number;
  total: number;
  /** Stärkste Einzelstunde, null wenn gar nichts vorliegt. */
  peak: HeatmapPeak | null;
  /** Summe je Wochentag, Index wie WEEKDAYS. */
  byWeekday: number[];
  /** Summe je Stunde, Index 0–23. */
  byHour: number[];
}

function emptyGrid(): number[][] {
  return Array.from({ length: WEEKDAYS.length }, () => new Array<number>(HOURS_PER_DAY).fill(0));
}

/**
 * Füllt das vollständige Raster aus den belegten Zellen.
 *
 * Zellen ausserhalb des Rasters werden verworfen statt zu werfen: Eine
 * unerwartete Zeitzonen- oder Treiberkonstellation soll die Seite nicht
 * unbrauchbar machen, sondern höchstens einen Wert weglassen.
 */
export function buildHeatmap(cells: readonly HeatmapCell[]): HeatmapGrid {
  const grid = emptyGrid();
  const byWeekday = new Array<number>(WEEKDAYS.length).fill(0);
  const byHour = new Array<number>(HOURS_PER_DAY).fill(0);

  let max = 0;
  let total = 0;
  let peak: HeatmapPeak | null = null;

  for (const cell of cells) {
    const { weekday, hour, total: value } = cell;

    if (!Number.isInteger(weekday) || weekday < 0 || weekday >= WEEKDAYS.length) continue;
    if (!Number.isInteger(hour) || hour < 0 || hour >= HOURS_PER_DAY) continue;
    if (!Number.isFinite(value) || value <= 0) continue;

    // Mehrfach gelieferte Zellen aufaddieren statt überschreiben.
    grid[weekday]![hour] += value;
    byWeekday[weekday]! += value;
    byHour[hour]! += value;
    total += value;

    const current = grid[weekday]![hour]!;
    if (current > max) {
      max = current;
      peak = { weekday, hour, total: current };
    }
  }

  return { cells: grid, max, total, peak, byWeekday, byHour };
}

/**
 * Anteil einer Zelle am Spitzenwert, 0–1.
 *
 * Getrennt von der Darstellung, weil die Stufung sonst in der JSX-Vorlage
 * verschwindet und niemand mehr sieht, wovon die Farbe abhängt.
 */
export function heatmapIntensity(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.min(1, value / max);
}

/** "Mi 21:00–22:00 Uhr" – die Spitzenzeit als Fliesstext. */
export function describePeak(peak: HeatmapPeak | null): string | null {
  if (!peak) return null;

  const day = WEEKDAYS[peak.weekday] ?? "?";
  const from = String(peak.hour).padStart(2, "0");
  const to = String((peak.hour + 1) % HOURS_PER_DAY).padStart(2, "0");

  return `${day} ${from}:00–${to}:00 Uhr`;
}
