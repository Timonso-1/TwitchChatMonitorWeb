import type { Metadata } from "next";
import Link from "next/link";
import { Repeat, UserPlus, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { cohortLabel } from "@/lib/analytics/retention";
import { DEFAULT_COHORT_WEEKS, MAX_COHORT_WEEKS, getRetention } from "@/lib/queries/retention";
import { cn, formatNumber, parsePositiveInt } from "@/lib/utils";

export const metadata: Metadata = { title: "Wiederkehrer" };
export const dynamic = "force-dynamic";

const WEEK_OPTIONS = [4, 8, 12];

/**
 * Farbe einer Zelle nach Quote.
 *
 * Deckkraft statt Farbverlauf, damit der Zusammenhang "dunkler = besser" in
 * beiden Erscheinungsbildern gleich bleibt – wie in der Heatmap.
 */
function cellStyle(percent: number): { backgroundColor: string } {
  if (percent <= 0) return { backgroundColor: "var(--color-muted)" };
  const share = Math.min(100, Math.round(8 + (percent / 100) * 92));
  return { backgroundColor: `color-mix(in srgb, var(--color-success) ${share}%, transparent)` };
}

export default async function RetentionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.ANALYTICS_VIEW);
  const params = await searchParams;

  const weeks = Math.min(parsePositiveInt(params.weeks, DEFAULT_COHORT_WEEKS), MAX_COHORT_WEEKS);
  const { table, newViewers, returning, returnRate } = await getRetention(weeks);

  return (
    <>
      <PageHeader
        title="Wiederkehrer"
        description="Wie viele Erstchatter in den Folgewochen wieder auftauchen. Eine Kohorte ist die Woche der ersten aufgezeichneten Nachricht."
        actions={
          <div className="flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-background)] p-0.5">
            {WEEK_OPTIONS.map((option) => (
              <Button
                key={option}
                variant="ghost"
                size="sm"
                asChild
                className={cn(
                  "h-7 px-2.5 text-xs",
                  option === weeks && "bg-[var(--color-accent)] font-medium",
                )}
              >
                <Link href={`/analytics/retention?weeks=${option}`}>{option} Wochen</Link>
              </Button>
            ))}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Neue Chatter" value={newViewers} icon={UserPlus} accent="brand" size="large" />
        <StatCard
          label="Davon wiedergekommen"
          value={returning}
          icon={Repeat}
          accent="success"
          size="large"
        />
        <StatCard
          label="Wiederkehrquote"
          value={`${returnRate} %`}
          hint="Beste Folgewoche je Kohorte"
          icon={Users}
          accent="info"
          size="large"
        />
      </div>

      <section className="space-y-4">
        <SectionHeader
          title="Kohortentabelle"
          description="Zeile = Woche des ersten Auftretens, Spalte = Wochen danach. Der Wert ist der Anteil der Kohorte, der in dieser Woche geschrieben hat."
        />

        {table.rows.length === 0 ? (
          <EmptyState
            title="Noch keine Kohorten"
            description="Im betrachteten Zeitraum wurden keine neuen Chatter aufgezeichnet."
            icon={Users}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
          />
        ) : (
          <PanelSurface className="overflow-x-auto scrollbar-thin p-4">
            <table className="w-full min-w-[40rem] border-separate border-spacing-1 text-sm">
              <thead>
                <tr>
                  <th className="w-24 text-left text-xs font-medium text-[var(--color-muted-foreground)]">Kohorte</th>
                  <th className="w-20 text-right text-xs font-medium text-[var(--color-muted-foreground)]">Größe</th>
                  {Array.from({ length: table.columns }, (_, offset) => (
                    <th
                      key={offset}
                      className="text-center text-xs font-medium text-[var(--color-muted-foreground)]"
                    >
                      {offset === 0 ? "Start" : `+${offset}`}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.cohort}>
                    <td className="text-xs font-medium">{cohortLabel(row.cohort)}</td>
                    <td className="text-right text-xs tabular-nums text-[var(--color-muted-foreground)]">
                      {formatNumber(row.size)}
                    </td>

                    {row.cells.map((cell) => (
                      <td
                        key={cell.offset}
                        title={`${formatNumber(cell.viewers)} von ${formatNumber(row.size)} Chattern`}
                        className="rounded-[4px] px-1 py-1.5 text-center text-xs tabular-nums ring-1 ring-inset ring-[var(--color-border)]"
                        style={cellStyle(cell.percent)}
                      >
                        {cell.percent > 0 ? `${cell.percent} %` : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr>
                  <td colSpan={2} className="pt-2 text-xs font-medium text-[var(--color-muted-foreground)]">
                    Schnitt
                  </td>
                  {table.averages.map((average, offset) => (
                    <td key={offset} className="pt-2 text-center text-xs font-medium tabular-nums">
                      {average > 0 ? `${average} %` : "—"}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>

            <p className="pt-3 text-xs text-[var(--color-subtle)]">
              Der Schnitt ist nach Kohortengröße gewichtet. Wochen, die für eine Kohorte noch nicht vergangen sind,
              fließen nicht ein.
            </p>
          </PanelSurface>
        )}
      </section>
    </>
  );
}
