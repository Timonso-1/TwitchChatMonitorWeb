import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * Lebenszeichen fuer Docker, Coolify und Monitoring - bewusst OHNE Anmeldung.
 * Prueft nur, ob die Datenbank antwortet, und verraet sonst nichts
 * (keine Versionen, keine Fehlertexte).
 */
export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
