import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Lebenszeichen fuer Docker und Coolify - bewusst OHNE Anmeldung und OHNE
 * Datenbankzugriff. Faellt die Datenbank kurz aus, bringt ein Neustart des
 * Containers nichts; er soll dann nicht als defekt gelten. Ob die Datenbank
 * antwortet, beantwortet `/api/health/ready`.
 */
export function GET() {
  return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
