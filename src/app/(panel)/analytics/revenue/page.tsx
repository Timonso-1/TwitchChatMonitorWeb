import type { Metadata } from "next";
import { Coins, Gift, Repeat, Star } from "lucide-react";
import { ComposedChart, DonutChart } from "@/components/charts";
import { ChartCard } from "@/components/chart-card";
import { FilterBar, FilterField } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { RangeSelector } from "@/components/range-selector";
import { RankingList, type RankingEntry } from "@/components/ranking-list";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { Alert } from "@/components/ui/alert";
import { Select } from "@/components/ui/select";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { resolveChannelFilter } from "@/lib/channel-filter";
import { listChannelFilterOptions } from "@/lib/queries/channels";
import { getRevenueReport } from "@/lib/queries/revenue";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { parseSearchParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Abos & Bits" };
export const dynamic = "force-dynamic";

export default async function RevenuePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.ANALYTICS_VIEW);
  const params = await searchParams;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 30 });

  const channels = await listChannelFilterOptions("events");
  const channelFilter = resolveChannelFilter(channels, parseSearchParam(params.channel));

  const report = await getRevenueReport(range, channelFilter.uuids);
  const rangePhrase = rangeSentence(range);

  const gifterEntries: RankingEntry[] = report.topGifters.map((entry, index) => ({
    id: `${entry.userName}-${index}`,
    label: entry.userName,
    value: entry.value,
  }));

  const cheererEntries: RankingEntry[] = report.topCheerers.map((entry) => ({
    id: entry.userId ?? entry.userName,
    label: entry.userName,
    value: entry.value,
    href: entry.userId ? `/viewers/${entry.userId}` : undefined,
  }));

  return (
    <>
      <PageHeader
        title="Abos & Bits"
        description="Abos, Geschenk-Abos und Bits im Zeitraum — die einzige Sicht auf das, was der Chat einbringt."
        actions={
          <RangeSelector
            basePath="/analytics/revenue"
            params={{ channel: channelFilter.value }}
            presets={TREND_PRESETS}
            range={range}
          />
        }
      />

      <FilterBar action="/analytics/revenue" hasActiveFilters={Boolean(channelFilter.value)}>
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

        {Object.entries(rangeParams(range)).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
      </FilterBar>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Abos gesamt" value={report.totals.subs} icon={Star} accent="brand" size="large" />
        <StatCard
          label="Davon verschenkt"
          value={report.totals.gifts}
          hint={`${report.totals.ownSubs} selbst abgeschlossen`}
          icon={Gift}
          accent="info"
          size="large"
        />
        <StatCard label="Wiederholungsabos" value={report.totals.resubs} icon={Repeat} accent="success" size="large" />
        <StatCard
          label="Bits"
          value={report.totals.bits}
          hint={`von ${report.totals.cheerers} Zuschauern`}
          icon={Coins}
          accent="warning"
          size="large"
        />
      </div>

      <Alert variant="info">
        Alle Angaben sind Stückzahlen. Was Twitch tatsächlich auszahlt, hängt von Vertrag, Region und Abzügen ab und
        steht in diesen Daten nicht — eine Euro-Angabe wäre geraten.
      </Alert>

      <ChartCard title="Verlauf" description={`Abos und Bits in ${rangePhrase}.`}>
        <ComposedChart
          data={report.timeline}
          xKey="bucket"
          areaSeries={{ key: "bits", label: "Bits", color: "chart-3", unit: "Bits" }}
          lineSeries={{ key: "subs", label: "Abos", color: "chart-1", unit: "Abos" }}
          height={280}
          xFormat={range.hourly ? "time" : "date"}
          xLabel={range.hourly ? "Uhrzeit" : "Datum"}
        />
      </ChartCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Abostufen" description="Verteilung der Abos auf die Twitch-Stufen.">
          <DonutChart
            data={report.tiers.map((tier) => ({ name: tier.label, value: tier.count }))}
            height={260}
            emptyMessage="Keine Abos im Zeitraum."
          />
        </ChartCard>

        <section className="space-y-4">
          <SectionHeader title="Größte Schenker" description="Nach Anzahl verschenkter Abos." />
          <RankingList
            entries={gifterEntries}
            unit="Abos"
            accent="info"
            showRank
            emptyMessage="Keine Geschenk-Abos im Zeitraum."
          />
        </section>
      </div>

      <section className="space-y-4">
        <SectionHeader title="Größte Bits-Geber" description="Summe der Bits im Zeitraum." />
        <RankingList
          entries={cheererEntries}
          unit="Bits"
          accent="warning"
          showRank
          emptyMessage="Keine Bits im Zeitraum."
        />
      </section>
    </>
  );
}
