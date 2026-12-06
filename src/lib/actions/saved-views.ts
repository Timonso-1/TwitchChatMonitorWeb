"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { assertAuthenticated } from "@/lib/auth/guard";
import { db } from "@/lib/db";
import { adminSavedViews } from "@/lib/db/schema";
import { MAX_SAVED_VIEWS, normalizeSavedViewHref, normalizeSavedViewName } from "@/lib/saved-views";

/**
 * Merkt die Ansicht vor oder entfernt sie, falls sie schon gemerkt ist.
 *
 * Jeder angemeldete Account darf eigene Ansichten verwalten; die Zielseite
 * prueft beim Aufruf selbst, ob er sie sehen darf. Ungueltige Adressen und
 * Eingaben ueber dem Limit werden still verworfen, weil die Aktion nur ueber
 * den Stern in der Kopfzeile ausgeloest wird.
 */
export async function toggleSavedViewAction(formData: FormData): Promise<void> {
  const session = await assertAuthenticated();

  const href = normalizeSavedViewHref(formData.get("href"));
  if (!href) return;

  const [existing] = await db
    .select({ id: adminSavedViews.id })
    .from(adminSavedViews)
    .where(and(eq(adminSavedViews.userUuid, session.userUuid), eq(adminSavedViews.href, href)))
    .limit(1);

  if (existing) {
    await db.delete(adminSavedViews).where(eq(adminSavedViews.id, existing.id));
  } else {
    const [total] = await db
      .select({ value: count() })
      .from(adminSavedViews)
      .where(eq(adminSavedViews.userUuid, session.userUuid));
    if ((total?.value ?? 0) >= MAX_SAVED_VIEWS) return;

    await db.insert(adminSavedViews).values({
      userUuid: session.userUuid,
      name: normalizeSavedViewName(formData.get("name"), href),
      href,
      createdAt: new Date(),
    });
  }

  revalidatePath("/", "layout");
}

/** Entfernt eine eigene Ansicht ueber ihre ID. */
export async function removeSavedViewAction(formData: FormData): Promise<void> {
  const session = await assertAuthenticated();

  const id = Number(formData.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return;

  await db
    .delete(adminSavedViews)
    .where(and(eq(adminSavedViews.id, id), eq(adminSavedViews.userUuid, session.userUuid)));

  revalidatePath("/", "layout");
}
