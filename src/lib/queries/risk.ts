import "server-only";
import { and, desc, inArray, isNotNull, like, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminViewerFlags, adminViewerNotes, messages, moderationActions, viewers } from "@/lib/db/schema";
import { inRange } from "@/lib/queries/range-filter";
import { getActiveWatchTerms } from "@/lib/queries/watchlist";
import { assessRisk, type RiskAssessment, type RiskSignals } from "@/lib/risk";
import { findMatches, type WatchTermLike } from "@/lib/watchlist";
import type { ResolvedRange } from "@/lib/range";

/**
 * Automatisch bewertete Auffälligkeiten je Zuschauer.
 *
 * Der Ablauf ist bewusst zweistufig: Erst werden Kandidaten über die
 * Moderationshistorie und kritische Notizen bestimmt, dann werden nur für
 * diese die teuren Wortfilter-Treffer gezählt. Ein Wortfilter-Lauf über alle
 * Zuschauer wäre ein Full Scan über `messages`.
 */

/** Wie viele Kandidaten höchstens bewertet werden. */
const MAX_CANDIDATES = 200;

/**
 * Obergrenze für den Wortfilter-Abgleich.
 *
 * Die Feinprüfung läuft in JavaScript, weil Regex-Begriffe nicht nach SQL
 * übersetzbar sind – dieselbe Einschränkung wie in der Trefferliste.
 */
const TERM_SCAN_LIMIT = 4000;

export interface RiskEntry {
  userId: string;
  userName: string;
  displayName: string | null;
  lastSeenAt: Date | null;
  messageCount: number;
  signals: RiskSignals;
  assessment: RiskAssessment;
  flags: string[];
  lastActionAt: Date | null;
}

export interface RiskFilters {
  range: ResolvedRange;
  channelUuids?: string[];
  /** Nur Einträge ab dieser Punktzahl. */
  minScore?: number;
  limit: number;
}

function moderationConditions(filters: RiskFilters): SQL[] {
  const conditions: SQL[] = [
    isNotNull(moderationActions.targetUserId),
    inRange(moderationActions.occurredAt, filters.range),
  ];
  if (filters.channelUuids?.length) {
    conditions.push(inArray(moderationActions.channelUuid, filters.channelUuids));
  }
  return conditions;
}

/** Grobe Vorauswahl der Nachrichten, die einen Begriff treffen könnten. */
function buildTermCondition(terms: WatchTermLike[]): SQL | undefined {
  const conditions: SQL[] = [];

  for (const term of terms) {
    if (term.matchType === "regex") {
      conditions.push(sql`${messages.content} REGEXP ${term.term}`);
    } else {
      conditions.push(like(messages.content, `%${term.term}%`));
    }
  }

  return conditions.length > 0 ? or(...conditions) : undefined;
}

/**
 * Zählt Wortfilter-Treffer je Zuschauer für eine begrenzte Kandidatenliste.
 *
 * Gibt eine Karte `userId -> { critical, warning }` zurück. Begriffe der Stufe
 * "info" bleiben aussen vor: Sie sind als Hinweis gedacht und sollen die
 * Bewertung nicht anheben.
 */
async function countTermHits(
  userIds: string[],
  filters: RiskFilters,
): Promise<Map<string, { critical: number; warning: number }>> {
  const result = new Map<string, { critical: number; warning: number }>();
  if (userIds.length === 0) return result;

  const allTerms = await getActiveWatchTerms();
  const relevant = allTerms.filter((term) => term.severity === "critical" || term.severity === "warning");
  if (relevant.length === 0) return result;

  const termCondition = buildTermCondition(relevant);
  if (!termCondition) return result;

  const conditions: SQL[] = [inRange(messages.receivedAt, filters.range), inArray(messages.userId, userIds), termCondition];
  if (filters.channelUuids?.length) conditions.push(inArray(messages.channelUuid, filters.channelUuids));

  const rows = await db
    .select({
      userId: messages.userId,
      channelUuid: messages.channelUuid,
      content: messages.content,
    })
    .from(messages)
    .where(and(...conditions))
    .orderBy(desc(messages.id))
    .limit(TERM_SCAN_LIMIT);

  for (const row of rows) {
    const matches = findMatches(row.content, relevant, row.channelUuid);
    if (matches.length === 0) continue;

    const entry = result.get(row.userId) ?? { critical: 0, warning: 0 };

    // Eine Nachricht zählt einmal je Stufe, nicht einmal je Treffer: Sonst
    // wiegt ein Satz mit fünf Schimpfwörtern so schwer wie fünf Vorfälle.
    if (matches.some((match) => match.severity === "critical")) entry.critical += 1;
    else if (matches.some((match) => match.severity === "warning")) entry.warning += 1;

    result.set(row.userId, entry);
  }

  return result;
}

export async function getRiskList(filters: RiskFilters): Promise<RiskEntry[]> {
  const [moderationRows, noteRows] = await Promise.all([
    db
      .select({
        userId: moderationActions.targetUserId,
        bans: sql<number>`SUM(CASE WHEN ${moderationActions.action} = 'ban' THEN 1 ELSE 0 END)`.mapWith(Number),
        timeouts: sql<number>`SUM(CASE WHEN ${moderationActions.action} = 'timeout' THEN 1 ELSE 0 END)`.mapWith(Number),
        deletes: sql<number>`SUM(CASE WHEN ${moderationActions.action} = 'delete' THEN 1 ELSE 0 END)`.mapWith(Number),
        channels: sql<number>`COUNT(DISTINCT ${moderationActions.channelUuid})`.mapWith(Number),
        lastAt: sql<Date>`MAX(${moderationActions.occurredAt})`,
      })
      .from(moderationActions)
      .where(and(...moderationConditions(filters)))
      .groupBy(moderationActions.targetUserId)
      .orderBy(desc(sql`COUNT(*)`))
      .limit(MAX_CANDIDATES),

    db
      .select({
        userId: adminViewerNotes.viewerUserId,
        critical: sql<number>`SUM(CASE WHEN ${adminViewerNotes.severity} = 'critical' THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      })
      .from(adminViewerNotes)
      .groupBy(adminViewerNotes.viewerUserId)
      .having(sql`SUM(CASE WHEN ${adminViewerNotes.severity} = 'critical' THEN 1 ELSE 0 END) > 0`),
  ]);

  const modMap = new Map(
    moderationRows.filter((row) => row.userId).map((row) => [row.userId as string, row]),
  );
  const noteMap = new Map(noteRows.map((row) => [row.userId, row.critical]));

  const candidateIds = [...new Set([...modMap.keys(), ...noteMap.keys()])].slice(0, MAX_CANDIDATES);
  if (candidateIds.length === 0) return [];

  const [viewerRows, termHits, flagRows] = await Promise.all([
    db
      .select({
        userId: viewers.userId,
        userName: viewers.userName,
        displayName: viewers.displayName,
        lastSeenAt: viewers.lastSeenAt,
        messageCount: viewers.messageCount,
      })
      .from(viewers)
      .where(inArray(viewers.userId, candidateIds)),

    countTermHits(candidateIds, filters),

    db
      .select({ userId: adminViewerFlags.viewerUserId, flag: adminViewerFlags.flag })
      .from(adminViewerFlags)
      .where(inArray(adminViewerFlags.viewerUserId, candidateIds)),
  ]);

  const viewerMap = new Map(viewerRows.map((row) => [row.userId, row]));

  const flagMap = new Map<string, string[]>();
  for (const row of flagRows) {
    flagMap.set(row.userId, [...(flagMap.get(row.userId) ?? []), row.flag]);
  }

  const minScore = filters.minScore ?? 1;
  const entries: RiskEntry[] = [];

  for (const userId of candidateIds) {
    const moderation = modMap.get(userId);
    const hits = termHits.get(userId);

    const signals: RiskSignals = {
      bans: moderation?.bans ?? 0,
      timeouts: moderation?.timeouts ?? 0,
      deletedMessages: moderation?.deletes ?? 0,
      criticalTermHits: hits?.critical ?? 0,
      warningTermHits: hits?.warning ?? 0,
      channelsWithActions: moderation?.channels ?? 0,
      criticalNotes: noteMap.get(userId) ?? 0,
    };

    const assessment = assessRisk(signals);
    if (assessment.score < minScore) continue;

    const viewer = viewerMap.get(userId);

    entries.push({
      userId,
      // Ohne Stammdatensatz bleibt wenigstens die ID – der Zuschauer war
      // auffällig, das soll nicht an einem fehlenden Namen scheitern.
      userName: viewer?.userName ?? userId,
      displayName: viewer?.displayName ?? null,
      lastSeenAt: viewer?.lastSeenAt ?? null,
      messageCount: viewer?.messageCount ?? 0,
      signals,
      assessment,
      flags: flagMap.get(userId) ?? [],
      lastActionAt: moderation?.lastAt ? new Date(moderation.lastAt) : null,
    });
  }

  return entries.sort((a, b) => b.assessment.score - a.assessment.score).slice(0, filters.limit);
}
