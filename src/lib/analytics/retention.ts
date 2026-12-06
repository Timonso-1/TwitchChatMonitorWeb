/**
 * Zuschauer-Retention nach Kohorten.
 *
 * Eine Kohorte ist die Woche, in der ein Zuschauer zum ersten Mal geschrieben
 * hat. Verfolgt wird, wie viele davon in den Folgewochen wieder aufgetaucht
 * sind. Die Rechnung ist bewusst von der Abfrage getrennt und ohne Datenbank
 * prüfbar.
 */

/** Grösse einer Kohorte: alle Erstchatter einer Woche. */
export interface CohortSize {
  /** Wochenbeginn als `YYYY-MM-DD` (Montag). */
  cohort: string;
  viewers: number;
}

/** Wie viele einer Kohorte in Woche `offset` wieder aktiv waren. */
export interface CohortActivity {
  cohort: string;
  /** 0 = Startwoche, 1 = eine Woche später … */
  offset: number;
  viewers: number;
}

export interface RetentionCell {
  offset: number;
  viewers: number;
  /** Anteil an der Kohortengrösse, 0–100, auf eine Stelle gerundet. */
  percent: number;
}

export interface RetentionRow {
  cohort: string;
  size: number;
  cells: RetentionCell[];
}

export interface RetentionTable {
  rows: RetentionRow[];
  /** Breite der Tabelle – höchster vorkommender Offset plus eins. */
  columns: number;
  /** Gewichteter Mittelwert je Offset über alle Kohorten, 0–100. */
  averages: number[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Baut die Kohortentabelle.
 *
 * `maxOffset` begrenzt die Breite: Ohne Deckel wächst die Tabelle mit dem
 * Zeitraum und wird unlesbar, sobald jemand zwölf Monate wählt.
 */
export function buildRetentionTable(
  sizes: readonly CohortSize[],
  activity: readonly CohortActivity[],
  maxOffset = 8,
): RetentionTable {
  const sizeByCohort = new Map<string, number>();
  for (const entry of sizes) {
    if (entry.viewers > 0) sizeByCohort.set(entry.cohort, entry.viewers);
  }

  // Zugriff über einen zusammengesetzten Schlüssel: die Aktivität kommt
  // ungeordnet und lückenhaft aus der Gruppierung.
  const activityByKey = new Map<string, number>();
  let widest = 0;

  for (const entry of activity) {
    if (entry.offset < 0 || entry.offset > maxOffset) continue;
    if (!sizeByCohort.has(entry.cohort)) continue;

    activityByKey.set(`${entry.cohort}:${entry.offset}`, entry.viewers);
    if (entry.offset > widest) widest = entry.offset;
  }

  const columns = widest + 1;

  // Neueste Kohorte zuerst: die ist für die Beurteilung am interessantesten.
  const cohorts = [...sizeByCohort.keys()].sort((a, b) => b.localeCompare(a));

  const rows: RetentionRow[] = cohorts.map((cohort) => {
    const size = sizeByCohort.get(cohort)!;
    const cells: RetentionCell[] = [];

    for (let offset = 0; offset < columns; offset++) {
      const viewers = activityByKey.get(`${cohort}:${offset}`) ?? 0;
      cells.push({ offset, viewers, percent: round1((viewers / size) * 100) });
    }

    return { cohort, size, cells };
  });

  // Gewichteter Mittelwert: Grosse Kohorten sollen den Schnitt stärker prägen
  // als eine Woche mit fünf Erstchattern.
  const averages: number[] = [];

  for (let offset = 0; offset < columns; offset++) {
    let viewers = 0;
    let base = 0;

    for (const row of rows) {
      // Eine Kohorte zählt nur mit, wenn dieser Offset schon vergangen ist.
      // Sonst zieht die jüngste Woche jeden Spätwert gegen null.
      const cell = row.cells[offset];
      if (!cell) continue;
      if (offset > 0 && cell.viewers === 0 && isIncomplete(row, offset)) continue;

      viewers += cell.viewers;
      base += row.size;
    }

    averages.push(base > 0 ? round1((viewers / base) * 100) : 0);
  }

  return { rows, columns, averages };
}

/**
 * Erkennt Zellen, die nur deshalb leer sind, weil die Woche noch nicht
 * vorbei ist: Ab der ersten Null bis zum Zeilenende liegt kein Wert mehr vor.
 */
function isIncomplete(row: RetentionRow, offset: number): boolean {
  for (let index = offset; index < row.cells.length; index++) {
    if ((row.cells[index]?.viewers ?? 0) > 0) return false;
  }
  return true;
}

/** "KW 31" aus einem Wochenbeginn `YYYY-MM-DD`. */
export function cohortLabel(cohort: string): string {
  const date = new Date(`${cohort}T00:00:00`);
  if (Number.isNaN(date.getTime())) return cohort;

  // ISO-8601: Die Woche gehört zum Jahr ihres Donnerstags.
  const target = new Date(date.getTime());
  target.setDate(target.getDate() + 3 - ((target.getDay() + 6) % 7));

  const firstThursday = new Date(target.getFullYear(), 0, 4);
  firstThursday.setDate(firstThursday.getDate() + 3 - ((firstThursday.getDay() + 6) % 7));

  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));

  return `KW ${week}`;
}
