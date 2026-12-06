"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AUDIT_ACTIONS, writeAudit } from "@/lib/audit";
import { AuthorizationError, assertPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { adminAlertTargets } from "@/lib/db/schema";
import { ALERT_KINDS, isValidWebhookUrl } from "@/lib/alert-targets";
import { TERM_SEVERITIES } from "@/lib/watchlist";
import { buildTestHit, sendToTarget } from "@/lib/watchlist-alerts";
import { errorState, fromZodError, successState, type ActionState } from "./types";

async function guard() {
  try {
    return { session: await assertPermission(PERMISSIONS.WATCHLIST_ALERTS), error: null as ActionState | null };
  } catch (error) {
    return {
      session: null,
      error: errorState(error instanceof AuthorizationError ? error.message : "Unerwarteter Fehler."),
    };
  }
}

const KIND_VALUES = ALERT_KINDS.map((kind) => kind.value) as [string, ...string[]];
const SEVERITY_VALUES = TERM_SEVERITIES.map((severity) => severity.value) as [string, ...string[]];

const targetSchema = z.object({
  name: z.string().trim().min(2, "Der Name ist zu kurz.").max(96, "Maximal 96 Zeichen."),
  kind: z.enum(KIND_VALUES, { message: "Unbekannte Art." }),
  url: z
    .string()
    .trim()
    .min(1, "Die Adresse fehlt.")
    .max(512, "Maximal 512 Zeichen.")
    .refine(isValidWebhookUrl, "Nur HTTPS-Adressen ohne Zugangsdaten sind erlaubt."),
  minSeverity: z.enum(SEVERITY_VALUES, { message: "Unbekannte Stufe." }),
  channelUuid: z.string().trim().max(36).optional(),
  active: z.boolean().default(true),
});

function readForm(formData: FormData) {
  const channelUuid = formData.get("channelUuid");

  return {
    name: formData.get("name"),
    kind: formData.get("kind") ?? "discord",
    url: formData.get("url"),
    minSeverity: formData.get("minSeverity") ?? "critical",
    channelUuid: typeof channelUuid === "string" && channelUuid.length > 0 ? channelUuid : undefined,
    active: formData.get("active") === "on" || formData.get("active") === "true",
  };
}

export async function createAlertTargetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guard();
  if (!session) return error!;

  const parsed = targetSchema.safeParse(readForm(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const now = new Date();

  await db.insert(adminAlertTargets).values({
    name: parsed.data.name,
    kind: parsed.data.kind,
    url: parsed.data.url,
    minSeverity: parsed.data.minSeverity,
    channelUuid: parsed.data.channelUuid ?? null,
    active: parsed.data.active,
    createdByUuid: session.user.uuid,
    createdByName: session.user.displayName ?? session.user.username,
    createdAt: now,
    updatedAt: now,
  });

  await writeAudit({
    action: AUDIT_ACTIONS.ALERT_TARGET_CREATED,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "alert_target",
    targetLabel: parsed.data.name,
    // Die Adresse enthält bei Discord das Zugriffstoken und gehört nicht ins Protokoll.
    metadata: { kind: parsed.data.kind, minSeverity: parsed.data.minSeverity },
  });

  revalidatePath("/alerts");
  return successState("Alarmziel angelegt.");
}

const updateSchema = targetSchema.extend({
  id: z.coerce.number().int().positive("Ungültiges Ziel."),
});

export async function updateAlertTargetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guard();
  if (!session) return error!;

  const parsed = updateSchema.safeParse({ ...readForm(formData), id: formData.get("id") });
  if (!parsed.success) return fromZodError(parsed.error);

  const [existing] = await db
    .select({ id: adminAlertTargets.id })
    .from(adminAlertTargets)
    .where(eq(adminAlertTargets.id, parsed.data.id))
    .limit(1);

  if (!existing) return errorState("Alarmziel wurde nicht gefunden.");

  await db
    .update(adminAlertTargets)
    .set({
      name: parsed.data.name,
      kind: parsed.data.kind,
      url: parsed.data.url,
      minSeverity: parsed.data.minSeverity,
      channelUuid: parsed.data.channelUuid ?? null,
      active: parsed.data.active,
      // Ein geänderter Zugang macht den alten Fehler gegenstandslos.
      lastError: null,
      updatedAt: new Date(),
    })
    .where(eq(adminAlertTargets.id, parsed.data.id));

  await writeAudit({
    action: AUDIT_ACTIONS.ALERT_TARGET_UPDATED,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "alert_target",
    targetId: String(parsed.data.id),
    targetLabel: parsed.data.name,
    metadata: { kind: parsed.data.kind, minSeverity: parsed.data.minSeverity, active: parsed.data.active },
  });

  revalidatePath("/alerts");
  return successState("Alarmziel aktualisiert.");
}

export async function deleteAlertTargetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guard();
  if (!session) return error!;

  const id = Number(formData.get("id"));
  if (!Number.isInteger(id) || id <= 0) return errorState("Ungültiges Ziel.");

  const [target] = await db.select().from(adminAlertTargets).where(eq(adminAlertTargets.id, id)).limit(1);
  if (!target) return errorState("Alarmziel wurde nicht gefunden.");

  await db.delete(adminAlertTargets).where(eq(adminAlertTargets.id, id));

  await writeAudit({
    action: AUDIT_ACTIONS.ALERT_TARGET_DELETED,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "alert_target",
    targetId: String(id),
    targetLabel: target.name,
    metadata: { kind: target.kind },
  });

  revalidatePath("/alerts");
  return successState("Alarmziel entfernt.");
}

/**
 * Schickt eine Testmeldung.
 *
 * Ohne diesen Knopf fällt eine falsche Adresse erst beim ersten echten Treffer
 * auf – also genau dann, wenn die Meldung gebraucht wird.
 */
export async function testAlertTargetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guard();
  if (!session) return error!;

  const id = Number(formData.get("id"));
  if (!Number.isInteger(id) || id <= 0) return errorState("Ungültiges Ziel.");

  const [target] = await db.select().from(adminAlertTargets).where(eq(adminAlertTargets.id, id)).limit(1);
  if (!target) return errorState("Alarmziel wurde nicht gefunden.");

  const result = await sendToTarget(
    {
      id: target.id,
      name: target.name,
      kind: target.kind,
      url: target.url,
      minSeverity: target.minSeverity,
      channelUuid: target.channelUuid,
      active: target.active,
    },
    buildTestHit(target.minSeverity),
  );

  await db
    .update(adminAlertTargets)
    .set(result.ok ? { lastSentAt: new Date(), lastError: null } : { lastError: result.error ?? "Unbekannter Fehler" })
    .where(eq(adminAlertTargets.id, id));

  await writeAudit({
    action: AUDIT_ACTIONS.ALERT_TARGET_TESTED,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "alert_target",
    targetId: String(id),
    targetLabel: target.name,
    outcome: result.ok ? "success" : "failure",
    metadata: { error: result.error ?? null },
  });

  revalidatePath("/alerts");

  return result.ok
    ? successState("Testmeldung verschickt.")
    : errorState(`Testmeldung fehlgeschlagen: ${result.error ?? "Unbekannter Fehler"}`);
}
