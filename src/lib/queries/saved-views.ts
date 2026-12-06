import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminSavedViews } from "@/lib/db/schema";

export interface SavedViewItem {
  id: number;
  name: string;
  href: string;
}

/** Die gespeicherten Ansichten eines Accounts, aelteste zuerst. */
export async function listSavedViews(userUuid: string): Promise<SavedViewItem[]> {
  return db
    .select({ id: adminSavedViews.id, name: adminSavedViews.name, href: adminSavedViews.href })
    .from(adminSavedViews)
    .where(eq(adminSavedViews.userUuid, userUuid))
    .orderBy(asc(adminSavedViews.id));
}
