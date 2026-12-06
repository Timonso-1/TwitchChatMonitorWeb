import type { Metadata } from "next";
import { BellRing, CheckCircle2, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PanelSurface } from "@/components/panel-surface";
import { SectionHeader } from "@/components/section-header";
import { StatCard } from "@/components/stat-card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTargetActions } from "./alert-target-actions";
import { AlertTargetDialog } from "./alert-target-dialog";
import { requirePermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { ALERT_KINDS } from "@/lib/alert-targets";
import { listAlertDeliveries, listAlertTargets } from "@/lib/queries/alerts";
import { listChannelOptions } from "@/lib/queries/channels";
import { severityStyle } from "@/lib/watchlist";
import { formatRelative, truncate } from "@/lib/utils";

export const metadata: Metadata = { title: "Alarmziele" };
export const dynamic = "force-dynamic";

function kindLabel(kind: string): string {
  return ALERT_KINDS.find((entry) => entry.value === kind)?.label ?? kind;
}

/**
 * Zeigt eine Webhook-Adresse gekürzt.
 *
 * Der Pfad enthält bei Discord das Zugriffstoken – wer über die Schulter
 * schaut, soll es nicht mitlesen können. Host und Anfang genügen, um das Ziel
 * wiederzuerkennen.
 */
function maskUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${truncate(parsed.pathname, 20)}`;
  } catch {
    return "—";
  }
}

export default async function AlertsPage() {
  await requirePermission(PERMISSIONS.WATCHLIST_ALERTS);

  const [targets, deliveries, channels] = await Promise.all([
    listAlertTargets(),
    listAlertDeliveries(30),
    listChannelOptions(),
  ]);

  const channelNames = new Map(channels.map((channel) => [channel.uuid, channel.name]));

  const activeCount = targets.filter((target) => target.active).length;
  const failingCount = targets.filter((target) => target.lastError).length;
  const sentCount = deliveries.filter((delivery) => delivery.status === "sent").length;

  const envFallback = Boolean(process.env.WATCHLIST_WEBHOOK_URL) && targets.length === 0;

  return (
    <>
      <PageHeader
        title="Alarmziele"
        description="Wohin Wortfilter-Treffer gemeldet werden. Der Versand läuft im Hintergrund — niemand muss das Panel offen halten."
        actions={<AlertTargetDialog mode="create" channels={channels} />}
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Aktive Ziele" value={activeCount} icon={BellRing} accent="brand" size="large" />
        <StatCard
          label="Zuletzt zugestellt"
          value={sentCount}
          hint="der letzten 30 Meldungen"
          icon={CheckCircle2}
          accent="success"
          size="large"
        />
        <StatCard label="Mit Fehler" value={failingCount} icon={TriangleAlert} accent="destructive" size="large" />
      </div>

      {envFallback && (
        <Alert variant="warning" title="Rückfallebene aktiv">
          Es ist kein Ziel angelegt, aber <code>WATCHLIST_WEBHOOK_URL</code> ist gesetzt. Solange das so bleibt, meldet
          das Panel kritische Treffer an diese Adresse. Sobald hier ein Ziel steht, wird die Variable nicht mehr
          verwendet.
        </Alert>
      )}

      <section className="space-y-4">
        <SectionHeader title="Ziele" description="Ein Treffer geht an jedes Ziel, dessen Stufe und Channel passen." />

        <PanelSurface>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Art</TableHead>
                <TableHead>Adresse</TableHead>
                <TableHead>Ab Stufe</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>

            <TableBody>
              {targets.length === 0 ? (
                <TableEmpty colSpan={7}>
                  Noch kein Ziel angelegt. Ohne Ziel bleiben Treffer nur im Panel sichtbar.
                </TableEmpty>
              ) : (
                targets.map((target) => {
                  const severity = severityStyle(target.minSeverity);

                  return (
                    <TableRow key={target.id}>
                      <TableCell className="font-medium">
                        {target.name}
                        {!target.active && (
                          <Badge variant="muted" className="ml-2">
                            inaktiv
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell className="text-[var(--color-muted-foreground)]">{kindLabel(target.kind)}</TableCell>

                      <TableCell className="font-mono text-xs text-[var(--color-subtle)]">
                        {maskUrl(target.url)}
                      </TableCell>

                      <TableCell>
                        <Badge variant={severity.badge}>{severity.label}</Badge>
                      </TableCell>

                      <TableCell className="text-[var(--color-muted-foreground)]">
                        {target.channelUuid ? (channelNames.get(target.channelUuid) ?? "unbekannt") : "alle"}
                      </TableCell>

                      <TableCell>
                        {target.lastError ? (
                          <span className="text-xs text-[var(--color-destructive)]" title={target.lastError}>
                            {truncate(target.lastError, 40)}
                          </span>
                        ) : target.lastSentAt ? (
                          <span className="text-xs text-[var(--color-muted-foreground)]">
                            zuletzt {formatRelative(target.lastSentAt)}
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--color-subtle)]">noch nichts gesendet</span>
                        )}
                      </TableCell>

                      <TableCell>
                        <AlertTargetActions
                          target={{
                            id: target.id,
                            name: target.name,
                            kind: target.kind,
                            url: target.url,
                            minSeverity: target.minSeverity,
                            channelUuid: target.channelUuid,
                            active: target.active,
                          }}
                          channels={channels}
                        />
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </PanelSurface>
      </section>

      <section className="space-y-4">
        <SectionHeader
          title="Zustellprotokoll"
          description="Die jüngsten Meldungen. Beantwortet die Frage, ob wirklich etwas rausgegangen ist."
        />

        <PanelSurface>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Zeitpunkt</TableHead>
                <TableHead>Ziel</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead>Zuschauer</TableHead>
                <TableHead>Begriff(e)</TableHead>
                <TableHead>Ergebnis</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {deliveries.length === 0 ? (
                <TableEmpty colSpan={6}>Noch keine Meldung verschickt.</TableEmpty>
              ) : (
                deliveries.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell className="text-xs text-[var(--color-muted-foreground)]">
                      {formatRelative(delivery.createdAt)}
                    </TableCell>
                    <TableCell>{delivery.targetName ?? "entferntes Ziel"}</TableCell>
                    <TableCell className="text-[var(--color-muted-foreground)]">{delivery.channelName}</TableCell>
                    <TableCell className="text-[var(--color-muted-foreground)]">{delivery.userName}</TableCell>
                    <TableCell className="font-mono text-xs">{truncate(delivery.terms, 40)}</TableCell>
                    <TableCell>
                      {delivery.status === "sent" ? (
                        <Badge variant="success">zugestellt</Badge>
                      ) : (
                        <Badge variant="destructive" title={delivery.error ?? undefined}>
                          fehlgeschlagen
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </PanelSurface>
      </section>
    </>
  );
}
