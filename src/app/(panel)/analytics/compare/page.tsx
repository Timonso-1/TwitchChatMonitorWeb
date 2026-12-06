import type { Metadata } from "next";
import { GitCompareArrows } from "lucide-react";
import { AreaChart } from "@/components/charts";
import { ChartCard } from "@/components/chart-card";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, FilterField } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { RangeSelector } from "@/components/range-selector";
import { SectionHeader } from "@/components/section-header";
import { Select } from "@/components/ui/select";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { resolveChannelFilter } from "@/lib/channel-filter";
import { listChannelFilterOptions } from "@/lib/queries/channels";
import { compareChannels, type ChannelComparison } from "@/lib/queries/compare";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { cn, formatNumber, parseSearchParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Channel-Vergleich" };
export const dynamic = "force-dynamic";

/** Die Kennzahlen der Gegenüberstellung, in der Reihenfolge der Anzeige. */
const METRICS: Array<{
  key: keyof ChannelComparison;
  label: string;
  hint?: string;
  /** true, wenn ein niedrigerer Wert der bessere ist. */
  lowerIsBetter?: boolean;
  suffix?: string;
}> = [
  { key: "messages", label: "Nachrichten" },
  { key: "uniqueChatters", label: "Aktive Chatter" },
  { key: "messagesPerChatter", label: "Nachrichten je Chatter", hint: "Mass für die Beteiligung" },
  { key: "newChatters", label: "Erstchatter" },
  { key: "events", label: "Events" },
  { key: "subs", label: "Abos" },
  { key: "bits", label: "Bits" },
  { key: "moderationActions", label: "Moderationsfälle", lowerIsBetter: true },
  { key: "bans", label: "Banns", lowerIsBetter: true },
  {
    key: "moderationPerThousand",
    label: "Fälle je 1000 Nachrichten",
    hint: "Macht unterschiedlich große Channels vergleichbar",
    lowerIsBetter: true,
  },
];

function metricValue(channel: ChannelComparison, key: keyof ChannelComparison): number {
  const value = channel[key];
  return typeof value === "number" ? value : 0;
}

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.ANALYTICS_VIEW);
  const params = await searchParams;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 30 });
  const channels = await listChannelFilterOptions("messages");

  const leftFilter = resolveChannelFilter(channels, parseSearchParam(params.left));
  const rightFilter = resolveChannelFilter(channels, parseSearchParam(params.right));

  const leftOption = channels.find((channel) => channel.twitchId === leftFilter.value);
  const rightOption = channels.find((channel) => channel.twitchId === rightFilter.value);

  const ready = Boolean(leftOption && rightOption && leftOption.twitchId !== rightOption.twitchId);

  const comparison = ready
    ? await compareChannels(
        { uuid: leftOption!.twitchId, name: leftOption!.label, uuids: leftOption!.uuids },
        { uuid: rightOption!.twitchId, name: rightOption!.label, uuids: rightOption!.uuids },
        range,
      )
    : null;

  const carried = { left: leftFilter.value, right: rightFilter.value };

  return (
    <>
      <PageHeader
        title="Channel-Vergleich"
        description="Zwei Channels im selben Zeitraum nebeneinander — statt zweimal dieselbe Detailseite zu öffnen."
        actions={
          <RangeSelector basePath="/analytics/compare" params={carried} presets={TREND_PRESETS} range={range} />
        }
      />

      <FilterBar action="/analytics/compare" hasActiveFilters={Boolean(leftFilter.value || rightFilter.value)}>
        <FilterField label="Channel A">
          <Select name="left" defaultValue={leftFilter.value ?? ""}>
            <option value="">Bitte wählen</option>
            {channels.map((channel) => (
              <option key={channel.twitchId} value={channel.twitchId}>
                {channel.label}
              </option>
            ))}
          </Select>
        </FilterField>

        <FilterField label="Channel B">
          <Select name="right" defaultValue={rightFilter.value ?? ""}>
            <option value="">Bitte wählen</option>
            {channels.map((channel) => (
              <option key={channel.twitchId} value={channel.twitchId}>
                {channel.label}
              </option>
            ))}
          </Select>
        </FilterField>

        {Object.entries(rangeParams(range)).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      </FilterBar>

      {!comparison ? (
        <EmptyState
          title="Zwei verschiedene Channels wählen"
          description="Der Vergleich braucht zwei unterschiedliche Channels. Wähle sie oben aus."
          icon={GitCompareArrows}
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
        />
      ) : (
        <>
          <section className="space-y-4">
            <SectionHeader
              title="Gegenüberstellung"
              description={`Alle Werte beziehen sich auf ${rangeSentence(range)}. Der jeweils bessere Wert ist hervorgehoben.`}
            />

            <PanelSurface className="overflow-x-auto scrollbar-thin">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)]">
                    <th className="px-4 py-3 text-left text-xs font-medium text-[var(--color-muted-foreground)]">
                      Kennzahl
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">{comparison.left.name}</th>
                    <th className="px-4 py-3 text-right font-semibold">{comparison.right.name}</th>
                  </tr>
                </thead>

                <tbody>
                  {METRICS.map((metric) => {
                    const leftValue = metricValue(comparison.left, metric.key);
                    const rightValue = metricValue(comparison.right, metric.key);

                    // Gleichstand hebt nichts hervor – sonst wirkt eine Seite
                    // besser, obwohl sich die Zahlen nicht unterscheiden.
                    const leftWins =
                      leftValue !== rightValue &&
                      (metric.lowerIsBetter ? leftValue < rightValue : leftValue > rightValue);
                    const rightWins = leftValue !== rightValue && !leftWins;

                    const winnerClass = "font-semibold text-[var(--color-success)]";

                    return (
                      <tr key={String(metric.key)} className="border-b border-[var(--color-border)] last:border-0">
                        <td className="px-4 py-2.5">
                          <span className="text-[var(--color-foreground)]">{metric.label}</span>
                          {metric.hint && (
                            <span className="block text-xs text-[var(--color-subtle)]">{metric.hint}</span>
                          )}
                        </td>
                        <td className={cn("px-4 py-2.5 text-right tabular-nums", leftWins && winnerClass)}>
                          {formatNumber(leftValue)}
                        </td>
                        <td className={cn("px-4 py-2.5 text-right tabular-nums", rightWins && winnerClass)}>
                          {formatNumber(rightValue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </PanelSurface>
          </section>

          <ChartCard title="Nachrichtenverlauf" description="Beide Channels auf derselben Zeitachse.">
            <AreaChart
              data={comparison.timeline}
              xKey="bucket"
              series={[
                { key: "left", label: comparison.left.name, color: "chart-1", unit: "Nachrichten" },
                { key: "right", label: comparison.right.name, color: "chart-2", unit: "Nachrichten" },
              ]}
              height={280}
              xFormat={range.hourly ? "time" : "date"}
              xLabel={range.hourly ? "Uhrzeit" : "Datum"}
            />
          </ChartCard>
        </>
      )}
    </>
  );
}
