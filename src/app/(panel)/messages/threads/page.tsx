import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare, Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { FilterBar, FilterField } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { RangeSelector } from "@/components/range-selector";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { resolveChannelFilter } from "@/lib/channel-filter";
import { listChannelFilterOptions } from "@/lib/queries/channels";
import { getTopThreads } from "@/lib/queries/threads";
import { TREND_PRESETS, rangeParams, rangeSentence, resolveRange } from "@/lib/range";
import { formatNumber, formatRelative, parseSearchParam, truncate } from "@/lib/utils";

export const metadata: Metadata = { title: "Antwortverläufe" };
export const dynamic = "force-dynamic";

export default async function ThreadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission(PERMISSIONS.MESSAGES_VIEW);
  const params = await searchParams;

  const range = resolveRange(params, { presets: TREND_PRESETS, fallbackDays: 7 });

  const channels = await listChannelFilterOptions("messages");
  const channelFilter = resolveChannelFilter(channels, parseSearchParam(params.channel));

  const threads = await getTopThreads(range, { channelUuids: channelFilter.uuids, limit: 30 });

  const totalReplies = threads.reduce((sum, thread) => sum + thread.replies, 0);
  const busiest = threads[0]?.replies ?? 0;

  return (
    <>
      <PageHeader
        title="Antwortverläufe"
        description="Nachrichten, auf die im Chat geantwortet wurde. Twitch speichert den Bezug — bisher blieb er ungenutzt."
        actions={
          <RangeSelector
            basePath="/messages/threads"
            params={{ channel: channelFilter.value }}
            presets={TREND_PRESETS}
            range={range}
          />
        }
      />

      <FilterBar action="/messages/threads" hasActiveFilters={Boolean(channelFilter.value)}>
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
        <StatCard label="Verläufe" value={threads.length} icon={MessagesSquare} accent="brand" size="large" />
        <StatCard label="Antworten gesamt" value={totalReplies} icon={Users} accent="info" size="large" />
        <StatCard label="Längster Verlauf" value={busiest} hint="direkte Antworten" accent="success" size="large" />
      </div>

      <section className="space-y-4">
        <SectionHeader
          title="Meistbeantwortet"
          description={`Sortiert nach direkten Antworten in ${rangeSentence(range)}.`}
        />

        {threads.length === 0 ? (
          <EmptyState
            title="Keine Antworten"
            description="Im gewählten Zeitraum wurde auf keine Nachricht geantwortet."
            icon={MessagesSquare}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
          />
        ) : (
          <PanelSurface className="space-y-2 p-3 sm:p-4">
            {threads.map((thread) => (
              <div
                key={thread.messageId}
                className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{thread.displayName ?? thread.userName}</span>
                    <Badge variant="outline">{thread.channelName}</Badge>
                    <Badge variant="primary">{formatNumber(thread.replies)} Antworten</Badge>
                    <Badge variant="muted">{formatNumber(thread.participants)} Beteiligte</Badge>
                  </div>

                  <p className="truncate text-sm text-[var(--color-muted-foreground)]">
                    „{truncate(thread.content, 160)}“
                  </p>

                  <p className="text-xs text-[var(--color-subtle)]">
                    {formatRelative(thread.receivedAt)} · letzte Antwort {formatRelative(thread.lastReplyAt)}
                  </p>
                </div>

                <Button variant="outline" size="sm" asChild className="shrink-0">
                  <Link href={`/messages/threads/${encodeURIComponent(thread.messageId)}`}>Verlauf öffnen</Link>
                </Button>
              </div>
            ))}
          </PanelSurface>
        )}
      </section>
    </>
  );
}
