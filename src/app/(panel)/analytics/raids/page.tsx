import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Swords, UserPlus, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, FilterField } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { RangeSelector } from "@/components/range-selector";
import { RankingList, type RankingEntry } from "@/components/ranking-list";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { TwitchProfileLink } from "@/components/twitch-profile-link";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { resolveChannelFilter } from "@/lib/channel-filter";
import { listChannelFilterOptions } from "@/lib/queries/channels";
import { getRaidReport } from "@/lib/queries/raids";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { formatNumber, formatRelative, parseSearchParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Raids" };
export const dynamic = "force-dynamic";

export default async function RaidsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.ANALYTICS_VIEW);
  const params = await searchParams;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 30 });

  const channels = await listChannelFilterOptions("events");
  const channelFilter = resolveChannelFilter(channels, parseSearchParam(params.channel));

  const report = await getRaidReport(range, channelFilter.uuids);
  const rangePhrase = rangeSentence(range);

  const incomingEntries: RankingEntry[] = report.topIncoming.map((partner) => ({
    id: partner.name,
    label: partner.name,
    sublabel: `${formatNumber(partner.raids)} Raid(s)`,
    value: partner.viewers,
  }));

  const receiverEntries: RankingEntry[] = report.topReceivers.map((partner) => ({
    id: partner.name,
    label: partner.name,
    sublabel: `${formatNumber(partner.raids)} Raid(s)`,
    value: partner.viewers,
  }));

  return (
    <>
      <PageHeader
        title="Raids"
        description="Wer wen raidet und wie viel Publikum dabei tatsächlich mitkommt."
        actions={
          <RangeSelector
            basePath="/analytics/raids"
            params={{ channel: channelFilter.value }}
            presets={TREND_PRESETS}
            range={range}
          />
        }
      />

      <FilterBar action="/analytics/raids" hasActiveFilters={Boolean(channelFilter.value)}>
        <FilterField label="Empfangender Channel">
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

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Raids" value={report.totals.raids} icon={Swords} accent="brand" size="large" />
        <StatCard
          label="Mitgebrachte Zuschauer"
          value={report.totals.viewers}
          icon={UserPlus}
          accent="success"
          size="large"
        />
        <StatCard label="Beteiligte Channels" value={report.totals.partners} icon={Users} accent="info" size="large" />
      </div>

      {report.edges.length === 0 ? (
        <EmptyState
          title="Keine Raids"
          description={`In ${rangePhrase} wurde kein Raid aufgezeichnet.`}
          icon={Swords}
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
        />
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="space-y-4">
              <SectionHeader title="Stärkste Zubringer" description="Nach mitgebrachten Zuschauern." />
              <RankingList entries={incomingEntries} unit="Zuschauer" accent="success" showRank />
            </section>

            <section className="space-y-4">
              <SectionHeader title="Meistbesuchte Channels" description="Wer am meisten empfangen hat." />
              <RankingList entries={receiverEntries} unit="Zuschauer" accent="brand" showRank />
            </section>
          </div>

          <section className="space-y-4">
            <SectionHeader
              title="Verbindungen"
              description={`Jede Zeile ist eine Raid-Beziehung in ${rangePhrase}, sortiert nach mitgebrachtem Publikum.`}
            />

            <PanelSurface>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Von</TableHead>
                    <TableHead />
                    <TableHead>Nach</TableHead>
                    <TableHead className="text-right">Raids</TableHead>
                    <TableHead className="text-right">Zuschauer</TableHead>
                    <TableHead className="text-right">Ø je Raid</TableHead>
                    <TableHead className="text-right">Zuletzt</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {report.edges.map((edge) => (
                    <TableRow key={`${edge.from}-${edge.toChannelUuid}`}>
                      <TableCell>
                        <span className="flex items-center gap-1.5">
                          {edge.fromUserId ? (
                            <Link href={`/viewers/${edge.fromUserId}`} className="font-medium hover:underline">
                              {edge.from}
                            </Link>
                          ) : (
                            <span className="font-medium">{edge.from}</span>
                          )}
                          <TwitchProfileLink login={edge.from} size="sm" />
                        </span>
                      </TableCell>

                      <TableCell className="w-6 text-[var(--color-subtle)]">
                        <ArrowRight className="size-3.5" />
                      </TableCell>

                      <TableCell>
                        <Link href={`/channels/${edge.toChannelUuid}`} className="hover:underline">
                          {edge.to}
                        </Link>
                      </TableCell>

                      <TableCell className="text-right tabular-nums">{formatNumber(edge.raids)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatNumber(edge.viewers)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-[var(--color-muted-foreground)]">
                        {formatNumber(edge.averageViewers)}
                      </TableCell>
                      <TableCell className="text-right text-xs text-[var(--color-subtle)]">
                        {formatRelative(edge.lastRaidAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </PanelSurface>
          </section>
        </>
      )}
    </>
  );
}
