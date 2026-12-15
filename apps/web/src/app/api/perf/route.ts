import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sanitizePerfEntry } from "@/lib/perf";

export const dynamic = "force-dynamic";

/**
 * Load-time records from the browser (docs/decisions/2026-12-15-load-time-tracking.md). Written as one structured log line
 * ({"perf":"screen-load",...}) that Vercel's log search and drains can read; nothing is stored in the database.
 * Only signed-in browsers may send, the body is small, and only known names and numbers survive (see sanitizePerfEntry).
 * No account, person, item or document appears in the line.
 */
export async function POST(request: Request) {
  const text = await request.text();
  if (text.length > 2000) return new NextResponse(null, { status: 413 });
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return new NextResponse(null, { status: 401 });
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return new NextResponse(null, { status: 400 }); }
  const entry = sanitizePerfEntry(parsed);
  if (!entry) return new NextResponse(null, { status: 400 });
  console.log(JSON.stringify({ perf: "screen-load", ...entry }));
  return new NextResponse(null, { status: 204 });
}
