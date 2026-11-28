import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { supabaseFileStore } from "@/lib/files/store";
import { MAX_THEME_UPLOAD, proposalFromFile, saveThemeFile } from "@/lib/brand/theme-files";

/**
 * A PowerPoint or Word file for the company brand (issue #750). mode=detect reads its theme and answers a proposal (nothing is saved); mode=save keeps it as the workspace's
 * document theme. A route and not a server action because theme files are larger than a server action may carry. Signed-in people only; the database function decides
 * who may save (a human workspace admin of the workspace named in the form).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose a PowerPoint or Word file first." }, { status: 400 });
  if (file.size > MAX_THEME_UPLOAD) return NextResponse.json({ error: "The file must be 10 MB or smaller." }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (form.get("mode") === "save") {
    const tenant = String(form.get("tenant") ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenant)) return NextResponse.json({ error: "Choose a workspace." }, { status: 400 });
    const r = await saveThemeFile({ rpc: (fn, args) => supabase.rpc(fn, args) as never, store: supabaseFileStore() }, { tenantId: tenant, name: file.name, bytes });
    return r.ok ? NextResponse.json({ ok: true, kind: r.kind, fileName: r.fileName }, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  const p = await proposalFromFile(file.name, bytes);
  return p.ok ? NextResponse.json({ proposal: p.proposal }) : NextResponse.json({ error: p.error }, { status: 400 });
}
