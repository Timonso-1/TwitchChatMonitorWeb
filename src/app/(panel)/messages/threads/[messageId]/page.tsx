import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CornerDownRight, MessagesSquare } from "lucide-react";
import { ChatName } from "@/components/chat-name";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { SectionHeader } from "@/components/section-header";
import { TwitchProfileLink } from "@/components/twitch-profile-link";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { getThread, type ThreadMessage } from "@/lib/queries/threads";
import { cn, formatDateTime, formatRelative } from "@/lib/utils";

export const metadata: Metadata = { title: "Antwortverlauf" };
export const dynamic = "force-dynamic";

/** Einrückung je Ebene. Ab der vierten bleibt sie stehen, sonst reisst die Spalte aus. */
const INDENT_REM = [0, 1.5, 3, 4.5, 4.5, 4.5, 4.5];

function MessageRow({ message, isRoot }: { message: ThreadMessage; isRoot?: boolean }) {
  const name = message.displayName ?? message.userName;

  return (
    <div
      style={{ marginLeft: `${INDENT_REM[Math.min(message.depth, INDENT_REM.length - 1)]}rem` }}
      className={cn(
        "rounded-lg border p-3",
        isRoot
          ? "border-[color-mix(in_srgb,var(--color-brand)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-brand)_6%,transparent)]"
          : "border-[var(--color-border)] bg-[var(--color-surface)]",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {!isRoot && <CornerDownRight className="size-3.5 shrink-0 text-[var(--color-subtle)]" />}

        <Link href={`/viewers/${message.userId}`} className="hover:underline">
          <ChatName color={message.color}>{name}</ChatName>
        </Link>

        <TwitchProfileLink login={message.userName} size="sm" />

        {isRoot && <Badge variant="primary">Ursprung</Badge>}

        <span
          className="ml-auto text-xs text-[var(--color-subtle)]"
          title={formatDateTime(message.receivedAt)}
        >
          {formatRelative(message.receivedAt)}
        </span>
      </div>

      <p className="mt-1.5 whitespace-pre-wrap break-words text-sm">{message.content}</p>
    </div>
  );
}

export default async function ThreadDetailPage({ params }: { params: Promise<{ messageId: string }> }) {
  await requirePermission(PERMISSIONS.MESSAGES_VIEW);

  const { messageId } = await params;
  const thread = await getThread(decodeURIComponent(messageId));

  if (!thread) notFound();

  return (
    <>
      <PageHeader
        title="Antwortverlauf"
        description={`${thread.replies.length} Antwort(en) im Channel ${thread.root.channelName}.`}
        backHref="/messages/threads"
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href={`/messages?channel=${encodeURIComponent(thread.root.channelUuid)}`}>Im Chatverlauf</Link>
          </Button>
        }
      />

      {thread.rootMissing && (
        <Alert variant="info">
          Die ursprüngliche Nachricht dieses Verlaufs liegt nicht mehr vor — sie ist älter als die Aufzeichnung. Der
          Verlauf beginnt deshalb bei der ältesten bekannten Antwort.
        </Alert>
      )}

      {thread.truncated && (
        <Alert variant="warning">
          Der Verlauf ist zu umfangreich, um ihn vollständig zu zeigen. Sehr tiefe oder sehr breite Äste wurden
          abgeschnitten.
        </Alert>
      )}

      <section className="space-y-4">
        <SectionHeader
          title="Verlauf"
          description="Zeitlich sortiert, die Einrückung zeigt die Antworttiefe."
        />

        <PanelSurface className="space-y-2 p-3 sm:p-4">
          <MessageRow message={thread.root} isRoot />

          {thread.replies.length === 0 ? (
            <p className="py-4 text-center text-sm text-[var(--color-subtle)]">
              <MessagesSquare className="mr-1.5 inline size-4" />
              Auf diese Nachricht wurde nicht geantwortet.
            </p>
          ) : (
            thread.replies.map((reply) => <MessageRow key={reply.id} message={reply} />)
          )}
        </PanelSurface>
      </section>
    </>
  );
}
