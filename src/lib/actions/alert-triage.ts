"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { AUDIT_ACTIONS, writeAudit } from "@/lib/audit";
import { assertPermission } from "@/lib/auth/guard";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { isTriageStatus } from "@/lib/alert-triage";
import { db } from "@/lib/db";
import { adminAlertTriage, messages } from "@/lib/db/schema";

/**
 * Setzt den Bearbeitungsstand eines Wortfilter-Treffers.
 *
 * "open" loescht den Eintrag; jeder andere Stand ersetzt einen vorhandenen.
 * Ungueltige Eingaben werden still verworfen – die Aktion wird nur ueber
 * Schaltflaechen der Trefferliste ausgeloest.
 */
export async function setWatchHitStatusAction(formData: FormData): Promise<void> {
  const session = await assertPermission(PERMISSIONS.WATCHLIST_MANAGE);

  const messageId = Number(formData.get("messageId"));
  const status = formData.get("status");
  if (!Number.isSafeInteger(messageId) || messageId <= 0 || !isTriageStatus(status)) return;

  const [message] = await db
    .select({ id: messages.id, userName: messages.userName })
    .from(messages)
    .where(eq(messages.id, messageId))
    .limit(1);
  if (!message) return;

  if (status === "open") {
    await db.delete(adminAlertTriage).where(eq(adminAlertTriage.messageId, messageId));
  } else {
    const values = {
      status,
      handledByUuid: session.user.uuid,
      handledByName: session.user.displayName ?? session.user.username,
      handledAt: new Date(),
    };
    await db
      .insert(adminAlertTriage)
      .values({ messageId, ...values })
      .onDuplicateKeyUpdate({ set: values });
  }

  await writeAudit({
    action: AUDIT_ACTIONS.WATCH_HIT_TRIAGED,
    actorUuid: session.user.uuid,
    actorName: session.user.username,
    targetType: "message",
    targetId: String(messageId),
    targetLabel: message.userName,
    metadata: { status },
  });

  revalidatePath("/watchlist/hits");
}
