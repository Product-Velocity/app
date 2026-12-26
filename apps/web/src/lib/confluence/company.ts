import "server-only";
import type { ConfluenceView, PublishRequestView, ReadRequestView } from "@/lib/documents";
import type { Db } from "./doc-access";
import { CONFLUENCE_TABLES } from "./scope";

/**
 * Where the workspace's own documents stand with Confluence (issue #804): the latest page of each, open requests to publish or update one, and open requests to
 * import a page. Read as the person, so row-level security applies. Only addresses, titles and versions; no text.
 */
export type CompanyConfluence = { pages: Map<string, ConfluenceView>; publish: Map<string, PublishRequestView>; refresh: Map<string, ReadRequestView>; imports: ReadRequestView[] };

export async function companyConfluence(supabase: Db, tenantId: string, docs: { id: string; version: number }[]): Promise<CompanyConfluence> {
  const t = CONFLUENCE_TABLES.workspace;
  const [p, q, r] = await Promise.all([
    supabase.from(t.pages).select("document_id, source, sync_direction, page_url, page_title, space_key, sync_mode, published_version, published_at, unlinked_at").eq("tenant_id", tenantId).order("created_at"),
    supabase.from(t.publishRequests).select("document_id, space_key, parent_url, page_title, sync_mode, note, ai_model, created_via").eq("tenant_id", tenantId),
    supabase.from(t.readRequests).select("kind, document_id, page_url, doc_kind, sync_mode, sync_direction, note, ai_model, created_via").eq("tenant_id", tenantId),
  ]);
  const version = new Map(docs.map((d) => [d.id, d.version]));
  const by = (via: string) => (via === "MCP" ? "Claude" : "a person");
  const pages = new Map<string, ConfluenceView>();
  for (const x of (p.data ?? []) as { document_id: string; source: "pv" | "external"; sync_direction: ConfluenceView["direction"]; page_url: string; page_title: string; space_key: string; sync_mode: "once" | "sync"; published_version: number; published_at: string | null; unlinked_at: string | null }[]) {
    const linked = x.unlinked_at === null;
    pages.set(x.document_id, { source: x.source, direction: x.sync_direction, pageUrl: x.page_url, pageTitle: x.page_title, spaceKey: x.space_key, syncMode: x.sync_mode, publishedVersion: x.published_version, publishedAt: x.published_at, linked, outOfDate: x.sync_direction !== "from_confluence" && linked && x.published_version < (version.get(x.document_id) ?? 0) });
  }
  const publish = new Map<string, PublishRequestView>();
  for (const x of (q.data ?? []) as { document_id: string; space_key: string | null; parent_url: string | null; page_title: string | null; sync_mode: "once" | "sync"; note: string | null; ai_model: string | null; created_via: string }[]) {
    publish.set(x.document_id, { mode: x.sync_mode, spaceKey: x.space_key, parentUrl: x.parent_url, title: x.page_title, note: x.note, requestedBy: by(x.created_via), aiModel: x.ai_model });
  }
  const refresh = new Map<string, ReadRequestView>();
  const imports: ReadRequestView[] = [];
  for (const x of (r.data ?? []) as { kind: "import" | "refresh"; document_id: string | null; page_url: string | null; doc_kind: string | null; sync_mode: "once" | "sync"; sync_direction: "from_confluence" | "both"; note: string | null; ai_model: string | null; created_via: string }[]) {
    const v: ReadRequestView = { kind: x.kind, pageUrl: x.page_url, docKind: x.doc_kind, mode: x.sync_mode, direction: x.sync_direction, note: x.note, requestedBy: by(x.created_via), aiModel: x.ai_model };
    if (x.kind === "import") imports.push(v); else if (x.document_id) refresh.set(x.document_id, v);
  }
  return { pages, publish, refresh, imports };
}
