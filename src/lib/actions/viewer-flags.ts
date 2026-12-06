"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AUDIT_ACTIONS, writeAudit } from "@/lib/audit";
import { AuthorizationError, assertPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { adminViewerFlags, viewers } from "@/lib/db/schema";
import { VIEWER_FLAGS, viewerFlagLabel } from "@/lib/viewer-flags";
import { errorState, fromZodError, successState, type ActionState } from "./types";

async function guard(permission: Parameters<typeof assertPermission>[0]) {
  try {
    return { session: await assertPermission(permission), error: null as ActionState | null };
  } catch (error) {
    return {
      session: null,
      error: errorState(error instanceof AuthorizationError ? error.message : "Unerwarteter Fehler."),
    };
  }
}

const FLAG_VALUES = VIEWER_FLAGS.map((flag) => flag.value) as [string, ...string[]];

const setSchema = z.object({
  viewerUserId: z.string().trim().min(1, "Zuschauer-ID fehlt.").max(32),
  flag: z.enum(FLAG_VALUES, { message: "Unbekannte Markierung." }),
  note: z.string().trim().max(255, "Maximal 255 Zeichen.").optional(),
});

/**
 * Setzt eine Markierung.
 *
 * Eine bereits gesetzte Markierung wird aktualisiert statt ein zweites Mal
 * angelegt – der eindeutige Schlüssel in der Tabelle lässt Letzteres ohnehin
 * nicht zu, und für die Anzeige ist es derselbe Zustand.
 */
export async function setViewerFlagAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guard(PERMISSIONS.VIEWERS_FLAGS_MANAGE);
  if (!session) return error!;

  const parsed = setSchema.safeParse({
    viewerUserId: formData.get("viewerUserId"),
    flag: formData.get("flag"),
    note: formData.get("note") ?? undefined,
  });

  if (!parsed.success) return fromZodError(parsed.error);

  const [viewer] = await db
    .select({ userName: viewers.userName })
    .from(viewers)
    .where(eq(viewers.userId, parsed.data.viewerUserId))
    .limit(1);

  if (!viewer) return errorState("Dieser Zuschauer ist nicht bekannt.");

  const [existing] = await db
    .select({ id: adminViewerFlags.id })
    .from(adminViewerFlags)
    .where(
      and(
        eq(adminViewerFlags.viewerUserId, parsed.data.viewerUserId),
        eq(adminViewerFlags.flag, parsed.data.flag),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .update(adminViewerFlags)
      .set({ note: parsed.data.note || null })
      .where(eq(adminViewerFlags.id, existing.id));
  } else {
    await db.insert(adminViewerFlags).values({
      viewerUserId: parsed.data.viewerUserId,
      viewerUserName: viewer.userName,
      flag: parsed.data.flag,
      note: parsed.data.note || null,
      createdByUuid: session.user.uuid,
      createdByName: session.user.displayName ?? session.user.username,
      createdAt: new Date(),
    });
  }

  await writeAudit({
    action: AUDIT_ACTIONS.VIEWER_FLAG_SET,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "viewer",
    targetId: parsed.data.viewerUserId,
    targetLabel: viewer.userName,
    metadata: { flag: parsed.data.flag, updated: Boolean(existing) },
  });

  revalidatePath(`/viewers/${parsed.data.viewerUserId}`);
  revalidatePath("/viewers");

  return successState(`Markierung „${viewerFlagLabel(parsed.data.flag)}“ gesetzt.`);
}

export async function removeViewerFlagAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { session, error } = await guard(PERMISSIONS.VIEWERS_FLAGS_MANAGE);
  if (!session) return error!;

  const id = Number(formData.get("id"));
  if (!Number.isInteger(id) || id <= 0) return errorState("Ungültige Markierung.");

  const [flag] = await db.select().from(adminViewerFlags).where(eq(adminViewerFlags.id, id)).limit(1);
  if (!flag) return errorState("Markierung wurde nicht gefunden.");

  await db.delete(adminViewerFlags).where(eq(adminViewerFlags.id, id));

  await writeAudit({
    action: AUDIT_ACTIONS.VIEWER_FLAG_REMOVED,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "viewer",
    targetId: flag.viewerUserId,
    targetLabel: flag.viewerUserName,
    metadata: { flag: flag.flag },
  });

  revalidatePath(`/viewers/${flag.viewerUserId}`);
  revalidatePath("/viewers");

  return successState(`Markierung „${viewerFlagLabel(flag.flag)}“ entfernt.`);
}
