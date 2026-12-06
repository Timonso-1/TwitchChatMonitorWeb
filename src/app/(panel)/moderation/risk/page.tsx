import type { Metadata } from "next";
import Link from "next/link";
import { AlertOctagon, ShieldAlert, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, FilterField } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { RangeSelector } from "@/components/range-selector";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { TwitchProfileLink } from "@/components/twitch-profile-link";
import { ViewerAvatar } from "@/components/viewer-avatar";
import { ViewerFlagBadges } from "@/components/viewer-flag-badges";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { resolveChannelFilter } from "@/lib/channel-filter";
import { listChannelFilterOptions } from "@/lib/queries/channels";
import { getRiskList } from "@/lib/queries/risk";
import { RISK_LEVEL_BADGES, RISK_LEVEL_LABELS } from "@/lib/risk";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { getCachedViewerAvatars } from "@/lib/twitch-api";
import { cn, formatNumber, formatRelative, parseSearchParam } from "@/lib/utils";

export const metadata: Metadata = { title: "Risiko-Ranking" };
export const dynamic = "force-dynamic";

const LEVEL_FILTERS = [
  { value: "", label: "Alle Stufen", minScore: 1 },
  { value: "elevated", label: "Ab erhöht", minScore: 30 },
  { value: "high", label: "Nur hoch", minScore: 80 },
];

export default async function RiskPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.MODERATION_RISK);
  const params = await searchParams;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 30 });

  const channels = await listChannelFilterOptions("moderation_actions");
  const channelFilter = resolveChannelFilter(channels, parseSearchParam(params.channel));

  const levelParam = parseSearchParam(params.level) ?? "";
  const level = LEVEL_FILTERS.find((entry) => entry.value === levelParam) ?? LEVEL_FILTERS[0]!;

  const entries = await getRiskList({
    range,
    channelUuids: channelFilter.uuids,
    minScore: level.minScore,
    limit: 50,
  });

  const avatars = await getCachedViewerAvatars(entries.map((entry) => entry.userId));

  const highCount = entries.filter((entry) => entry.assessment.level === "high").length;
  const crossChannel = entries.filter((entry) => entry.signals.channelsWithActions > 1).length;

  const carried = { channel: channelFilter.value, level: level.value || undefined };

  return (
    <>
      <PageHeader
        title="Risiko-Ranking"
        description="Aus den Daten berechnete Auffälligkeiten: Maßnahmen, gelöschte Nachrichten und Wortfilter-Treffer zu einer Kennzahl verdichtet."
        actions={
          <RangeSelector basePath="/moderation/risk" params={carried} presets={TREND_PRESETS} range={range} />
        }
      />

      <FilterBar
        action="/moderation/risk"
        hasActiveFilters={Boolean(channelFilter.value) || Boolean(level.value)}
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

        <FilterField label="Stufe">
          <Select name="level" defaultValue={level.value}>
            {LEVEL_FILTERS.map((entry) => (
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
        <StatCard label="Bewertete Zuschauer" value={entries.length} icon={Users} accent="brand" size="large" />
        <StatCard label="Stufe hoch" value={highCount} icon={AlertOctagon} accent="destructive" size="large" />
        <StatCard
          label="In mehreren Channels"
          value={crossChannel}
          icon={ShieldAlert}
          accent="warning"
          size="large"
        />
      </div>

      <Alert variant="info">
        Die Bewertung ist eine Arbeitshilfe, kein Urteil. Sie ergibt sich allein aus aufgezeichneten Daten — die
        manuell gepflegte{" "}
        <Link href="/watchboard" className="underline">
          Beobachtungsliste
        </Link>{" "}
        beantwortet die andere Hälfte der Frage.
      </Alert>

      <section className="space-y-4">
        <SectionHeader title="Auffällige Zuschauer" description={`Sortiert nach Punktzahl in ${rangeSentence(range)}.`} />

        {entries.length === 0 ? (
          <EmptyState
            title="Nichts Auffälliges"
            description="Im gewählten Zeitraum gibt es keine Zuschauer, gegen die moderiert wurde oder zu denen kritische Vermerke vorliegen."
            icon={AlertOctagon}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
          />
        ) : (
          <PanelSurface className="space-y-2 p-3 sm:p-4">
            {entries.map((entry, index) => {
              const name = entry.displayName ?? entry.userName;
              const severe = entry.assessment.level === "high";

              return (
                <div
                  key={entry.userId}
                  className={cn(
                    "flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center",
                    severe
                      ? "border-[color-mix(in_srgb,var(--color-destructive)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-destructive)_6%,transparent)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)]",
                  )}
                >
                  <span className="w-5 shrink-0 text-xs tabular-nums text-[var(--color-subtle)]">{index + 1}</span>

                  <ViewerAvatar name={name} imageUrl={avatars.get(entry.userId)?.profileImageUrl} size="md" />

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/viewers/${entry.userId}`} className="truncate font-medium hover:underline">
                        {name}
                      </Link>
                      <TwitchProfileLink login={entry.userName} size="sm" />

                      <Badge variant={RISK_LEVEL_BADGES[entry.assessment.level]}>
                        {RISK_LEVEL_LABELS[entry.assessment.level]} · {entry.assessment.score}
                      </Badge>

                      <ViewerFlagBadges flags={entry.flags} />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {entry.assessment.reasons.map((reason) => (
                        <Badge key={reason} variant="outline">
                          {reason}
                        </Badge>
                      ))}
                    </div>

                    <p className="text-xs text-[var(--color-subtle)]">
                      {formatNumber(entry.messageCount)} Nachrichten
                      {entry.lastSeenAt && ` · zuletzt gesehen ${formatRelative(entry.lastSeenAt)}`}
                      {entry.lastActionAt && ` · letzte Maßnahme ${formatRelative(entry.lastActionAt)}`}
                    </p>
                  </div>

                  <Button variant="outline" size="sm" asChild className="shrink-0">
                    <Link href={`/viewers/${entry.userId}`}>Profil</Link>
                  </Button>
                </div>
              );
            })}
          </PanelSurface>
        )}
      </section>
    </>
  );
}
