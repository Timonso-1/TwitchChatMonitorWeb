import type { Metadata } from "next";
import { Clock, Flame, MessageSquare } from "lucide-react";
import { ActivityHeatmap } from "@/components/activity-heatmap";
import { BarChart } from "@/components/charts";
import { ChartCard } from "@/components/chart-card";
import { FilterBar, FilterField } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { RangeSelector } from "@/components/range-selector";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { Select } from "@/components/ui/select";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { WEEKDAYS, describePeak } from "@/lib/analytics/heatmap";
import { resolveChannelFilter } from "@/lib/channel-filter";
import { listChannelFilterOptions } from "@/lib/queries/channels";
import { getHeatmap, type HeatmapMetric } from "@/lib/queries/heatmap";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { formatNumber, parseSearchParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Aktivitätszeiten" };
export const dynamic = "force-dynamic";

const METRICS: Array<{ value: HeatmapMetric; label: string; unit: string }> = [
  { value: "messages", label: "Nachrichten", unit: "Nachrichten" },
  { value: "moderation", label: "Moderationsfälle", unit: "Fälle" },
];

export default async function HeatmapPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.ANALYTICS_VIEW);
  const params = await searchParams;

  const channelParam = parseSearchParam(params.channel);
  const metricParam = parseSearchParam(params.metric);
  const metric: HeatmapMetric = metricParam === "moderation" ? "moderation" : "messages";
  const metricInfo = METRICS.find((entry) => entry.value === metric)!;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 30 });

  const source = metric === "moderation" ? "moderation_actions" : "messages";
  const channels = await listChannelFilterOptions(source);
  const channelFilter = resolveChannelFilter(channels, channelParam);

  const grid = await getHeatmap({ range, channelUuids: channelFilter.uuids, metric });

  const peakText = describePeak(grid.peak);
  const rangePhrase = rangeSentence(range);

  // Der ruhigste Tag ist die Kehrseite der Spitze und beantwortet die Frage,
  // wann sich Wartungsarbeiten oder eine Pause anbieten.
  const quietestWeekday =
    grid.total > 0 ? grid.byWeekday.indexOf(Math.min(...grid.byWeekday.filter((value) => value >= 0))) : -1;

  const weekdayData = WEEKDAYS.map((label, index) => ({ day: label, total: grid.byWeekday[index] ?? 0 }));
  const hourData = grid.byHour.map((total, hour) => ({ hour: `${String(hour).padStart(2, "0")}h`, total }));

  const carriedParams = { channel: channelFilter.value, metric };

  return (
    <>
      <PageHeader
        title="Aktivitätszeiten"
        description="Wann der Chat wirklich lebt — aufgeschlüsselt nach Wochentag und Stunde."
        actions={
          <RangeSelector
            basePath="/analytics/heatmap"
            params={carriedParams}
            presets={TREND_PRESETS}
            range={range}
          />
        }
      />

      <FilterBar
        action="/analytics/heatmap"
        hasActiveFilters={Boolean(channelFilter.value) || metric !== "messages"}
      >
        <FilterField label="Channel">
          <Select name="channel" defaultValue={channelFilter.value ?? ""}>
            <option value="">Alle Channels</option>
            {channels.map((channel) => (
              <option key={channel.twitchId} value={channel.twitchId}>
                {channel.label}
              </option>
            ))}
          </Select>
        </FilterField>

        <FilterField label="Kennzahl">
          <Select name="metric" defaultValue={metric}>
            {METRICS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </Select>
        </FilterField>

        {Object.entries(rangeParams(range)).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      </FilterBar>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label={`${metricInfo.label} in ${rangePhrase}`}
          value={grid.total}
          icon={MessageSquare}
          accent="brand"
          size="large"
        />
        <StatCard
          label="Stärkste Stunde"
          value={peakText ?? "—"}
          hint={grid.peak ? `${formatNumber(grid.peak.total)} ${metricInfo.unit}` : undefined}
          icon={Flame}
          accent="warning"
          size="large"
        />
        <StatCard
          label="Ruhigster Wochentag"
          value={quietestWeekday >= 0 ? (WEEKDAYS[quietestWeekday] ?? "—") : "—"}
          hint={
            quietestWeekday >= 0 ? `${formatNumber(grid.byWeekday[quietestWeekday] ?? 0)} ${metricInfo.unit}` : undefined
          }
          icon={Clock}
          accent="info"
          size="large"
        />
      </div>

      <section className="space-y-4">
        <SectionHeader
          title="Wochentag × Stunde"
          description={`Je dunkler, desto mehr ${metricInfo.unit} in ${rangePhrase}. Die stärkste Stunde ist umrandet.`}
        />
        <PanelSurface className="p-4">
          <ActivityHeatmap grid={grid} unit={metricInfo.unit} />
        </PanelSurface>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Nach Wochentag" description="Summe über den gewählten Zeitraum.">
          <BarChart
            data={weekdayData}
            xKey="day"
            series={[{ key: "total", label: metricInfo.label, color: "chart-1" }]}
            height={240}
            xLabel="Wochentag"
          />
        </ChartCard>

        <ChartCard title="Nach Tageszeit" description="Summe je Stunde über alle Wochentage.">
          <BarChart
            data={hourData}
            xKey="hour"
            series={[{ key: "total", label: metricInfo.label, color: "chart-2" }]}
            height={240}
            xLabel="Stunde"
          />
        </ChartCard>
      </div>
    </>
  );
}
