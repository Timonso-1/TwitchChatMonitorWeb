import { HOURS_PER_DAY, WEEKDAYS, heatmapIntensity, type HeatmapGrid } from "@/lib/analytics/heatmap";
import { formatNumber } from "@/lib/utils";

interface ActivityHeatmapProps {
  grid: HeatmapGrid;
  /** Einheit für die Beschriftung der Zellen, z. B. "Nachrichten". */
  unit: string;
}

/**
 * Wochentag × Stunde als Raster.
 *
 * Bewusst eine Server-Komponente ohne Diagrammbibliothek: Das Raster ist reines
 * CSS-Grid, die Werte stehen als `title` an der Zelle. Recharts hätte hier
 * nichts beizutragen und würde nur Client-Code nachladen.
 *
 * Die Einfärbung läuft über die Deckkraft einer einzigen Farbe statt über einen
 * Farbverlauf: So bleibt der Zusammenhang "dunkler = mehr" in beiden
 * Erscheinungsbildern erhalten, ohne zwei Paletten zu pflegen.
 */
export function ActivityHeatmap({ grid, unit }: ActivityHeatmapProps) {
  const hours = Array.from({ length: HOURS_PER_DAY }, (_, hour) => hour);

  return (
    <div className="overflow-x-auto scrollbar-thin">
      <div className="min-w-[46rem] space-y-1">
        {/* Stundenachse. Nur jede dritte Stunde wird beschriftet, sonst
            überlagern sich die Zahlen bei schmalen Spalten. */}
        <div className="flex gap-1 pl-9">
          {hours.map((hour) => (
            <div key={hour} className="flex-1 text-center text-[0.6rem] leading-none text-[var(--color-subtle)]">
              {hour % 3 === 0 ? String(hour).padStart(2, "0") : ""}
            </div>
          ))}
        </div>

        {WEEKDAYS.map((day, weekday) => (
          <div key={day} className="flex items-center gap-1">
            <div className="w-8 shrink-0 text-xs font-medium text-[var(--color-muted-foreground)]">{day}</div>

            {hours.map((hour) => {
              const value = grid.cells[weekday]?.[hour] ?? 0;
              const intensity = heatmapIntensity(value, grid.max);
              const isPeak = grid.peak?.weekday === weekday && grid.peak.hour === hour;

              return (
                <div
                  key={hour}
                  title={`${day} ${String(hour).padStart(2, "0")}:00 – ${formatNumber(value)} ${unit}`}
                  className="aspect-square flex-1 rounded-[3px] ring-1 ring-inset ring-[var(--color-border)]"
                  style={{
                    // Ein Sockel von 8 %, damit belegte Stunden mit wenigen
                    // Nachrichten nicht wie leere aussehen.
                    backgroundColor:
                      value > 0
                        ? `color-mix(in srgb, var(--color-brand) ${Math.round(8 + intensity * 92)}%, transparent)`
                        : "var(--color-muted)",
                    outline: isPeak ? "2px solid var(--color-foreground)" : undefined,
                    outlineOffset: isPeak ? "1px" : undefined,
                  }}
                />
              );
            })}
          </div>
        ))}

        <div className="flex items-center justify-end gap-2 pt-1.5 text-[0.65rem] text-[var(--color-subtle)]">
          <span>weniger</span>
          {[0, 0.25, 0.5, 0.75, 1].map((step) => (
            <span
              key={step}
              className="size-3 rounded-[3px] ring-1 ring-inset ring-[var(--color-border)]"
              style={{
                backgroundColor:
                  step === 0
                    ? "var(--color-muted)"
                    : `color-mix(in srgb, var(--color-brand) ${Math.round(8 + step * 92)}%, transparent)`,
              }}
            />
          ))}
          <span>mehr</span>
        </div>
      </div>
    </div>
  );
}
