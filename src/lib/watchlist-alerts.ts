import "server-only";
import { eq, gt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminAlertDeliveries, adminAlertTargets, messages } from "@/lib/db/schema";
import { getActiveWatchTerms } from "@/lib/queries/watchlist";
import { getCachedViewerAvatars } from "@/lib/twitch-api";
import { buildWatchlistAlertPayload, type WatchlistAlertHit } from "@/lib/discord";
import { buildGenericAlertPayload, highestSeverity, shouldDeliver, type AlertTargetRule } from "@/lib/alert-targets";
import { findMatches, severityStyle } from "@/lib/watchlist";
import { PUSH_MIN_SEVERITY } from "@/lib/push";
import { getVapidConfig, pushWatchlistHit } from "@/lib/push-server";

/**
 * Hintergrund-Polling für Wortfilter-Alerts.
 *
 * Bewusst als Timer statt echtem Event, weil der Bot direkt in die Datenbank
 * schreibt – das Panel bekommt neue Nachrichten nur durch Nachfragen mit. So
 * müssen Mods das Panel nicht offen halten, um benachrichtigt zu werden.
 *
 * Die Ziele stehen in `admin_alert_targets` und lassen sich im Panel pflegen.
 * `WATCHLIST_WEBHOOK_URL` bleibt als Rückfallebene bestehen: Eine bestehende
 * Installation soll nach dem Update weiter melden, ohne dass jemand erst ein
 * Ziel anlegt.
 */

const POLL_INTERVAL_MS = 15_000;
const BATCH_LIMIT = 500;
/** Schutz gegen einen gefluteten Webhook, falls sehr viele Treffer auf einmal ankommen. */
const MAX_ALERTS_PER_CYCLE = 10;

/** Kennung des Ziels aus der Umgebungsvariable – es steht in keiner Tabelle. */
const ENV_TARGET_ID = 0;

interface AlertState {
  lastMessageId: number;
}

const globalForAlerts = globalThis as unknown as {
  __watchlistAlertState?: AlertState;
  __watchlistAlertTimer?: ReturnType<typeof setInterval>;
  __watchlistAlertRunning?: boolean;
};

export interface ResolvedAlertTarget extends AlertTargetRule {
  id: number;
  name: string;
  kind: string;
  url: string;
}

async function getLatestMessageId(): Promise<number> {
  const [row] = await db.select({ id: sql<number>`MAX(${messages.id})`.mapWith(Number) }).from(messages);
  return row?.id ?? 0;
}

/**
 * Aktive Ziele, ergänzt um die Umgebungsvariable.
 *
 * Die Rückfallebene greift nur, solange kein Ziel angelegt ist: Sonst würde
 * ein Team, das die Ziele im Panel pflegt, zusätzlich weiter an die alte
 * Adresse melden, ohne dass das irgendwo sichtbar wäre.
 */
export async function resolveAlertTargets(): Promise<ResolvedAlertTarget[]> {
  const rows = await db
    .select({
      id: adminAlertTargets.id,
      name: adminAlertTargets.name,
      kind: adminAlertTargets.kind,
      url: adminAlertTargets.url,
      minSeverity: adminAlertTargets.minSeverity,
      channelUuid: adminAlertTargets.channelUuid,
      active: adminAlertTargets.active,
    })
    .from(adminAlertTargets)
    .where(eq(adminAlertTargets.active, true));

  if (rows.length > 0) return rows;

  const fallbackUrl = process.env.WATCHLIST_WEBHOOK_URL;
  if (!fallbackUrl) return [];

  return [
    {
      id: ENV_TARGET_ID,
      name: "WATCHLIST_WEBHOOK_URL",
      kind: "discord",
      url: fallbackUrl,
      minSeverity: "critical",
      channelUuid: null,
      active: true,
    },
  ];
}

export interface AlertHit extends WatchlistAlertHit {
  channelUuid: string;
  severity: string;
  /** Zeilen-ID aus `messages` – Schlüssel gegen Doppelmeldungen. */
  messageRowId: number;
}

/**
 * Schickt einen Treffer an ein Ziel.
 *
 * Wirft nicht: Ein nicht erreichbarer Webhook darf weder das Polling noch die
 * übrigen Ziele aufhalten. Das Ergebnis landet im Protokoll.
 */
export async function sendToTarget(
  target: ResolvedAlertTarget,
  hit: AlertHit,
): Promise<{ ok: boolean; error?: string }> {
  const payload =
    target.kind === "webhook"
      ? buildGenericAlertPayload(hit, process.env.APP_URL)
      : buildWatchlistAlertPayload(hit, process.env.APP_URL);

  try {
    const response = await fetch(target.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });

    // Discord drosselt Webhooks und antwortet dann mit 429. Ohne diese Pruefung
    // gilt jede Antwort als Erfolg und verworfene Alarme fallen niemandem auf.
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status} ${response.statusText}`.slice(0, 255) };
    }

    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unbekannter Fehler";
    return { ok: false, error: message.slice(0, 255) };
  }
}

/** Hält Ergebnis und Zeitpunkt am Ziel fest und schreibt das Protokoll. */
async function recordDelivery(
  target: ResolvedAlertTarget,
  hit: AlertHit,
  result: { ok: boolean; error?: string },
): Promise<void> {
  const now = new Date();

  try {
    await db
      .insert(adminAlertDeliveries)
      .values({
        targetId: target.id,
        messageRowId: hit.messageRowId,
        channelName: hit.channelName,
        userName: hit.userName,
        severity: hit.severity,
        terms: hit.terms.join(", ").slice(0, 255),
        status: result.ok ? "sent" : "failed",
        error: result.error ?? null,
        createdAt: now,
      })
      // Der eindeutige Schlüssel aus Ziel und Nachricht verhindert Doppelmeldungen.
      .onDuplicateKeyUpdate({ set: { status: result.ok ? "sent" : "failed", error: result.error ?? null } });
  } catch (error) {
    console.error("[watchlist-alerts] Protokolleintrag fehlgeschlagen:", error);
  }

  // Das Ziel aus der Umgebungsvariable hat keine Zeile, die sich pflegen liesse.
  if (target.id === ENV_TARGET_ID) return;

  try {
    await db
      .update(adminAlertTargets)
      .set(result.ok ? { lastSentAt: now, lastError: null } : { lastError: result.error ?? "Unbekannter Fehler" })
      .where(eq(adminAlertTargets.id, target.id));
  } catch (error) {
    console.error("[watchlist-alerts] Zielstatus konnte nicht aktualisiert werden:", error);
  }
}

/**
 * Ein Durchlauf der Prüfung.
 *
 * Der Aufrufer stellt sicher, dass nie zwei gleichzeitig laufen – siehe
 * `runCycle`. Ohne das verschickt ein langsamer Durchlauf seine Alarme ein
 * zweites Mal, weil der Cursor erst am Ende vorrueckt.
 */
async function checkForHits(): Promise<void> {
  const state = globalForAlerts.__watchlistAlertState;
  if (!state) return;

  const targets = await resolveAlertTargets();
  // Browser-Benachrichtigungen brauchen kein Alarmziel; sie sind ein eigener Weg.
  const pushEnabled = getVapidConfig() !== null;

  // Ohne Ziel oder ohne Begriff gibt es nichts zu melden. Der Cursor rückt
  // trotzdem vor, damit ein später angelegtes Ziel nicht die gesamte
  // Zwischenzeit auf einen Schlag nachmeldet.
  if (targets.length === 0 && !pushEnabled) {
    state.lastMessageId = await getLatestMessageId();
    return;
  }

  const terms = await getActiveWatchTerms();
  if (terms.length === 0) {
    state.lastMessageId = await getLatestMessageId();
    return;
  }

  const rows = await db
    .select({
      id: messages.id,
      channelUuid: messages.channelUuid,
      channelId: messages.channelId,
      channelName: messages.channelName,
      userId: messages.userId,
      userName: messages.userName,
      displayName: messages.displayName,
      content: messages.content,
      receivedAt: messages.receivedAt,
    })
    .from(messages)
    .where(gt(messages.id, state.lastMessageId))
    .orderBy(messages.id)
    .limit(BATCH_LIMIT);

  if (rows.length === 0) return;

  // Erst suchen, dann senden. Der Cursor darf nur bis zur letzten Zeile
  // vorruecken, die wirklich geprueft wurde – sonst gehen die Nachrichten
  // hinter der Obergrenze verloren, statt im naechsten Durchlauf dranzukommen.
  const hits: AlertHit[] = [];
  let lastProcessedId = state.lastMessageId;

  for (const row of rows) {
    if (hits.length >= MAX_ALERTS_PER_CYCLE) break;

    const matches = findMatches(row.content, terms, row.channelUuid);

    if (matches.length > 0) {
      hits.push({
        messageRowId: row.id,
        channelUuid: row.channelUuid,
        channelId: row.channelId,
        channelName: row.channelName,
        userId: row.userId,
        userName: row.userName,
        displayName: row.displayName,
        content: row.content,
        receivedAt: row.receivedAt,
        avatarUrl: null,
        terms: [...new Set(matches.map((match) => match.term))],
        // Die stärkste getroffene Stufe entscheidet, welche Ziele anspringen.
        severity: highestSeverity(matches.map((match) => match.severity)),
      });
    }

    lastProcessedId = row.id;
  }

  if (hits.length > 0) {
    // Avatare gebuendelt statt einzeln je Alarm: das war eine Datenbankabfrage
    // pro Meldung und hat die Durchlaufzeit unnoetig hochgetrieben.
    const avatars = await getCachedViewerAvatars(hits.map((hit) => hit.userId)).catch(() => new Map());

    for (const hit of hits) {
      hit.avatarUrl = avatars.get(hit.userId)?.profileImageUrl ?? null;

      for (const target of targets) {
        if (!shouldDeliver(target, { channelUuid: hit.channelUuid, severities: [hit.severity] })) continue;

        const result = await sendToTarget(target, hit);
        await recordDelivery(target, hit, result);
      }

      if (pushEnabled && hit.severity === PUSH_MIN_SEVERITY) {
        await pushWatchlistHit({
          channelName: hit.channelName,
          userName: hit.userName,
          displayName: hit.displayName,
          terms: hit.terms,
        });
      }
    }
  }

  state.lastMessageId = lastProcessedId;
}

/**
 * Führt einen Durchlauf aus, sofern nicht schon einer läuft.
 *
 * `setInterval` feuert unabhängig davon, ob der vorige Durchlauf fertig ist.
 * Da der Cursor erst am Ende vorrückt, würde ein überlappender Durchlauf
 * dieselben Nachrichten noch einmal lesen und die Alarme doppelt verschicken.
 * Ein übersprungener Takt kostet nichts: der nächste liest ohnehin alles nach.
 */
async function runCycle(): Promise<void> {
  if (globalForAlerts.__watchlistAlertRunning) return;
  globalForAlerts.__watchlistAlertRunning = true;

  try {
    await checkForHits();
  } catch (error) {
    console.error("[watchlist-alerts] Prüfung fehlgeschlagen:", error);
  } finally {
    globalForAlerts.__watchlistAlertRunning = false;
  }
}

/**
 * Startet das Polling einmalig pro Serverprozess. Der Startpunkt ist die
 * zu diesem Zeitpunkt neueste Nachricht – so löst ein Neustart keine
 * Flut alter Treffer aus.
 *
 * Der Timer läuft unabhängig davon, ob gerade ein Ziel eingetragen ist: Ziele
 * lassen sich im laufenden Betrieb anlegen, und dafür soll kein Neustart des
 * Dienstes nötig sein. Ohne Ziel kostet ein Durchlauf eine einzige Abfrage.
 */
export function startWatchlistAlertPolling(): void {
  if (globalForAlerts.__watchlistAlertTimer) return;

  void getLatestMessageId()
    .then((latestId) => {
      globalForAlerts.__watchlistAlertState = { lastMessageId: latestId };
    })
    .catch((error) => {
      console.error("[watchlist-alerts] Start fehlgeschlagen:", error);
    });

  globalForAlerts.__watchlistAlertTimer = setInterval(() => {
    void runCycle();
  }, POLL_INTERVAL_MS);
}

/**
 * Beispieltreffer für den Testversand aus der Verwaltung.
 *
 * Trägt bewusst `messageRowId: 0`: Der Testversand soll das Protokoll nicht
 * mit einer echten Nachrichten-ID belegen und damit eine spätere echte
 * Meldung blockieren.
 */
export function buildTestHit(severity: string): AlertHit {
  return {
    messageRowId: 0,
    channelUuid: "00000000-0000-0000-0000-000000000000",
    channelId: "0",
    channelName: "testkanal",
    userId: "0",
    userName: "testzuschauer",
    displayName: "Testzuschauer",
    content: `Testmeldung aus dem TwitchPanel (Stufe: ${severityStyle(severity).label}).`,
    receivedAt: new Date(),
    avatarUrl: null,
    terms: ["testbegriff"],
    severity,
  };
}
