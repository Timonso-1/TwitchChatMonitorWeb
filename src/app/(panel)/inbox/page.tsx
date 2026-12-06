import type { Metadata } from "next";
import Link from "next/link";
import { AlertOctagon, Bot, CheckCircle2, Radar } from "lucide-react";
import { ChatName } from "@/components/chat-name";
import { ClampedContent } from "@/components/clamped-content";
import { EmptyState } from "@/components/empty-state";
import { HighlightedMessage } from "@/components/highlighted-message";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { SectionHeader } from "@/components/section-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { setWatchHitStatusAction } from "@/lib/actions/alert-triage";
import { requireAnyPermission } from "@/lib/auth/guard";
import { PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import { getRiskList } from "@/lib/queries/risk";
import { getSpamSuspects } from "@/lib/queries/spam";
import { findWatchHits, getActiveWatchTerms } from "@/lib/queries/watchlist";
import { TREND_PRESETS, resolveRange } from "@/lib/range";
import { RISK_LEVEL_BADGES, RISK_LEVEL_LABELS } from "@/lib/risk";
import { SPAM_LEVEL_BADGES, SPAM_LEVEL_LABELS } from "@/lib/spam";
import { formatDateTime, formatRelative } from "@/lib/utils";

export const metadata: Metadata = { title: "Posteingang" };
export const dynamic = "force-dynamic";

/** Wie viele Einträge je Quelle erscheinen. Der Rest steht auf den Detailseiten. */
const PER_SOURCE = 6;

/**
 * Sammelstelle für alles, was Aufmerksamkeit braucht: offene Wortfilter-Treffer,
 * auffällige Zuschauer und Spam-Verdacht der letzten sieben Tage. Jede Quelle
 * erscheint nur, wenn der Account sie auch sehen darf.
 */
export default async function InboxPage() {
  const session = await requireAnyPermission([
    PERMISSIONS.WATCHLIST_VIEW,
    PERMISSIONS.MODERATION_RISK,
  ]);

  const granted = session.user.permissions;
  const canWatch = hasPermission(granted, PERMISSIONS.WATCHLIST_VIEW);
  const canRisk = hasPermission(granted, PERMISSIONS.MODERATION_RISK);
  const canManageHits = hasPermission(granted, PERMISSIONS.WATCHLIST_MANAGE);

  const range = resolveRange({ range: "7" }, { presets: TREND_PRESETS, fallbackDays: 7 });

  const [watch, risk, spam] = await Promise.all([
    canWatch
      ? getActiveWatchTerms().then((terms) =>
          findWatchHits(terms, { status: "open", range, page: 1, pageSize: PER_SOURCE }),
        )
      : null,
    canRisk ? getRiskList({ range, minScore: 30, limit: PER_SOURCE }) : null,
    canRisk ? getSpamSuspects({ range, limit: PER_SOURCE }) : null,
  ]);

  const spamSuspects = spam?.filter((entry) => entry.assessment.level !== "none") ?? null;
  const allClear =
    (watch?.hits.length ?? 0) === 0 && (risk?.length ?? 0) === 0 && (spamSuspects?.length ?? 0) === 0;

  return (
    <>
      <PageHeader title="Posteingang" description="Was in den letzten 7 Tagen Aufmerksamkeit braucht." />

      {allClear && (
        <EmptyState
          title="Alles ruhig"
          description="Keine offenen Treffer, keine auffälligen Zuschauer und kein Spam-Verdacht."
          icon={CheckCircle2}
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-card)]"
        />
      )}

      {watch && watch.hits.length > 0 && (
        <section className="space-y-3">
          <SectionHeader
            title="Offene Wortfilter-Treffer"
            description="Neueste zuerst. Bearbeitete und ignorierte Treffer erscheinen hier nicht mehr."
            actions={
              <Button variant="outline" size="sm" asChild>
                <Link href="/watchlist/hits?range=7">Alle ansehen</Link>
              </Button>
            }
          />
          <PanelSurface className="space-y-2 p-3 sm:p-4">
            {watch.hits.map((hit) => (
              <div
                key={hit.id}
                className="flex flex-col gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3 sm:flex-row sm:items-center"
              >
                <Radar className="hidden size-4 shrink-0 text-[var(--color-subtle)] sm:block" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-meta">
                    <Link href={`/viewers/${hit.userId}`} className="hover:underline">
                      <ChatName color={hit.color} className="font-medium">
                        {hit.displayName ?? hit.userName}
                      </ChatName>
                    </Link>
                    <span>in {hit.channelName}</span>
                    <span>· {formatDateTime(hit.receivedAt)}</span>
                  </div>
                  <ClampedContent lines={2}>
                    <HighlightedMessage content={hit.content} matches={hit.matches} />
                  </ClampedContent>
                </div>
                {canManageHits && (
                  <form action={setWatchHitStatusAction} className="flex shrink-0 gap-1">
                    <input type="hidden" name="messageId" value={hit.id} />
                    <Button size="sm" variant="outline" name="status" value="handled">
                      Bearbeitet
                    </Button>
                    <Button size="sm" variant="ghost" name="status" value="ignored">
                      Ignorieren
                    </Button>
                  </form>
                )}
              </div>
            ))}
          </PanelSurface>
        </section>
      )}

      {risk && risk.length > 0 && (
        <section className="space-y-3">
          <SectionHeader
            title="Auffällige Zuschauer"
            description="Ab Stufe „erhöht“."
            actions={
              <Button variant="outline" size="sm" asChild>
                <Link href="/moderation/risk?range=7">Risiko-Ranking</Link>
              </Button>
            }
          />
          <PanelSurface className="space-y-2 p-3 sm:p-4">
            {risk.map((entry) => (
              <div
                key={entry.userId}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
              >
                <AlertOctagon className="size-4 shrink-0 text-[var(--color-subtle)]" />
                <Link href={`/viewers/${entry.userId}`} className="font-medium hover:underline">
                  {entry.displayName ?? entry.userName}
                </Link>
                <Badge variant={RISK_LEVEL_BADGES[entry.assessment.level]}>
                  {RISK_LEVEL_LABELS[entry.assessment.level]} · {entry.assessment.score}
                </Badge>
                {entry.assessment.reasons.slice(0, 2).map((reason) => (
                  <Badge key={reason} variant="outline">
                    {reason}
                  </Badge>
                ))}
                {entry.lastActionAt && (
                  <span className="ml-auto text-xs text-[var(--color-subtle)]">
                    letzte Maßnahme {formatRelative(entry.lastActionAt)}
                  </span>
                )}
              </div>
            ))}
          </PanelSurface>
        </section>
      )}

      {spamSuspects && spamSuspects.length > 0 && (
        <section className="space-y-3">
          <SectionHeader
            title="Spam-Verdacht"
            description="Konten mit mindestens mittlerem Verdacht."
            actions={
              <Button variant="outline" size="sm" asChild>
                <Link href="/moderation/spam?range=7">Spam-Verdacht</Link>
              </Button>
            }
          />
          <PanelSurface className="space-y-2 p-3 sm:p-4">
            {spamSuspects.map((entry) => (
              <div
                key={entry.userId}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
              >
                <Bot className="size-4 shrink-0 text-[var(--color-subtle)]" />
                <Link href={`/viewers/${entry.userId}`} className="font-medium hover:underline">
                  {entry.displayName ?? entry.userName}
                </Link>
                <Badge variant={SPAM_LEVEL_BADGES[entry.assessment.level]}>
                  {SPAM_LEVEL_LABELS[entry.assessment.level]} · {entry.assessment.score}
                </Badge>
                {entry.sampleContent && (
                  <span className="min-w-0 max-w-md truncate text-xs text-[var(--color-muted-foreground)]">
                    „{entry.sampleContent}“
                  </span>
                )}
              </div>
            ))}
          </PanelSurface>
        </section>
      )}
    </>
  );
}
