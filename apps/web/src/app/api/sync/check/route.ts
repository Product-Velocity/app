import { NextResponse } from "next/server";
import { startSync } from "@/app/(workspace)/portfolio/sync";

/**
 * The check half of Sync for one batch of initiatives (#808 slice 3). A route, not a server action, because a browser tab runs its server
 * actions one at a time and the batches must run side by side. It does exactly what `startSync` does: the same role checks and tenant scoping
 * (inside it), applies what the tracker owns, writes nothing to any tracker. Only the app's own pages may call it.
 */
export const maxDuration = 60;

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  let same = false;
  try { same = origin !== null && new URL(origin).host === host; } catch { /* not a URL */ }
  if (!same) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) && body.ids.every((i) => typeof i === "string") ? (body.ids as string[]) : [];
  return NextResponse.json(await startSync(ids, { board: false }), { headers: { "cache-control": "no-store" } });
}
