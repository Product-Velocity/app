import "server-only";
import { createClient } from "@/lib/supabase/server";
import { json } from "./http";
import { CONFLUENCE_TABLES, type DocScope } from "./scope";

const UUID = /^[0-9a-f-]{36}$/i;
export type Db = Awaited<ReturnType<typeof createClient>>;

/**
 * The document a Confluence request is about, read as the signed-in person (so row-level security applies), and whether that person may publish: a Creator or
 * Admin who is not a service account (CLAUDE.md rule 3; platform staff are not workspace members, so they are refused as well).
 */
export async function loadDocForPublish(id: string) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: json({ error: "Sign in first." }, 401) } as const;
  if (!UUID.test(id)) return { ok: false, error: json({ error: "Document not found." }, 404) } as const;
  // a document of an initiative, or else one of the workspace itself (issue #804)
  const { data: own } = await supabase.from("item_documents").select("id, tenant_id, item_id, kind, title, body, version, ai_draft, status").eq("id", id).maybeSingle();
  const { data: ws } = own ? { data: null } : await supabase.from("workspace_documents").select("id, tenant_id, kind, title, body, version, ai_draft, status").eq("id", id).maybeSingle();
  const doc = own ?? (ws ? { ...ws, item_id: null } : null);
  if (!doc) return { ok: false, error: json({ error: "Document not found." }, 404) } as const;
  const d = doc as { id: string; tenant_id: string; item_id: string | null; kind: string; title: string; body: string; version: number; ai_draft: boolean; status: string };
  const scope: DocScope = d.item_id ? "item" : "workspace";
  const { data: me } = await supabase.from("tenant_members").select("role, is_service_account").eq("tenant_id", d.tenant_id).eq("user_id", auth.user.id).maybeSingle();
  const canPublish = Boolean(me && (me.role === "creator" || me.role === "admin") && !me.is_service_account);
  return { ok: true, supabase, doc: d, scope, tables: CONFLUENCE_TABLES[scope], canPublish, userId: auth.user.id } as const;
}

