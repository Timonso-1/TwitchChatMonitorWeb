import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Copy, Link2 } from "lucide-react";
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
import { getSpamSuspects } from "@/lib/queries/spam";
import { SPAM_LEVEL_BADGES, SPAM_LEVEL_LABELS } from "@/lib/spam";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { getCachedViewerAvatars } from "@/lib/twitch-api";
import { cn, formatNumber, formatRelative, parseSearchParam, truncate } from "@/lib/utils";

export const metadata: Metadata = { title: "Spam-Verdacht" };
export const dynamic = "force-dynamic";

export default async function SpamPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.MODERATION_RISK);
  const params = await searchParams;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 7 });

  const channels = await listChannelFilterOptions("messages");
  const channelFilter = resolveChannelFilter(channels, parseSearchParam(params.channel));

  const entries = await getSpamSuspects({ range, channelUuids: channelFilter.uuids, limit: 50 });
  const avatars = await getCachedViewerAvatars(entries.map((entry) => entry.userId));

  const likely = entries.filter((entry) => entry.assessment.level === "likely").length;
  const crossChannel = entries.filter((entry) => entry.signals.channelsWithSameContent > 1).length;
  const withLinks = entries.filter((entry) => entry.signals.messagesWithLink > 0).length;

  return (
    <>
      <PageHeader
        title="Spam-Verdacht"
        description="Konten, die sich wiederholen, denselben Text in mehrere Channels streuen oder im Sekundentakt schreiben."
        actions={
          <RangeSelector
            basePath="/moderation/spam"
            params={{ channel: channelFilter.value }}
            presets={TREND_PRESETS}
            range={range}
          />
        }
      />

      <FilterBar action="/moderation/spam" hasActiveFilters={Boolean(channelFilter.value)}>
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

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Sehr wahrscheinlich Spam" value={likely} icon={Bot} accent="destructive" size="large" />
        <StatCard label="Über mehrere Channels" value={crossChannel} icon={Copy} accent="warning" size="large" />
        <StatCard label="Mit Links" value={withLinks} icon={Link2} accent="info" size="large" />
      </div>

      <Alert variant="warning">
        Kein Signal ist für sich ein Beweis: Ein Emote-Spammer wiederholt sich ebenso, und wer in vielen Channels
        aktiv ist, schreibt dort oft Ähnliches. Auffällig ist erst die Kombination — die Belege stehen an jedem
        Eintrag.
      </Alert>

      <section className="space-y-4">
        <SectionHeader title="Verdachtsfälle" description={`Sortiert nach Punktzahl in ${rangeSentence(range)}.`} />

        {entries.length === 0 ? (
          <EmptyState
            title="Kein Verdacht"
            description="Im gewählten Zeitraum wiederholt sich kein Konto auffällig oft."
            icon={Bot}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
          />
        ) : (
          <PanelSurface className="space-y-2 p-3 sm:p-4">
            {entries.map((entry, index) => {
              const name = entry.displayName ?? entry.userName;
              const severe = entry.assessment.level === "likely";

              return (
                <div
                  key={entry.userId}
                  className={cn(
                    "flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-start",
                    severe
                      ? "border-[color-mix(in_srgb,var(--color-destructive)_30%,transparent)] bg-[color-mix(in_srgb,var(--color-destructive)_6%,transparent)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)]",
                  )}
                >
                  <span className="w-5 shrink-0 pt-1 text-xs tabular-nums text-[var(--color-subtle)]">
                    {index + 1}
                  </span>

                  <ViewerAvatar name={name} imageUrl={avatars.get(entry.userId)?.profileImageUrl} size="md" />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/viewers/${entry.userId}`} className="truncate font-medium hover:underline">
                        {name}
                      </Link>
                      <TwitchProfileLink login={entry.userName} size="sm" />

                      <Badge variant={SPAM_LEVEL_BADGES[entry.assessment.level]}>
                        {SPAM_LEVEL_LABELS[entry.assessment.level]} · {entry.assessment.score}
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

                    {entry.sampleContent && (
                      <p className="truncate rounded border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1 font-mono text-xs text-[var(--color-muted-foreground)]">
                        „{truncate(entry.sampleContent, 160)}“
                      </p>
                    )}

                    <p className="text-xs text-[var(--color-subtle)]">
                      {formatNumber(entry.signals.messages)} Nachrichten ·{" "}
                      {formatNumber(entry.signals.distinctContents)} verschiedene Texte · {entry.channels} Channel(s)
                      {entry.lastSeenAt && ` · zuletzt ${formatRelative(entry.lastSeenAt)}`}
                    </p>
                  </div>

                  <Button variant="outline" size="sm" asChild className="shrink-0">
                    <Link href={`/messages?user=${encodeURIComponent(entry.userName)}`}>Nachrichten</Link>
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
