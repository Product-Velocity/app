import { NextResponse } from "next/server";
import { docKindLabel, type SyncDirection, type SyncState } from "@pv/domain";
import { documentSyncState } from "@/lib/confluence/state";
import { json } from "@/lib/confluence/http";
import { confluenceRequest, confluenceSiteFor } from "@/lib/confluence/server";
import { createClient } from "@/lib/supabase/server";

// "To send" for Confluence (issue #693): the documents of the given initiatives that are kept in sync with a Confluence page and have a newer version than the page
// holds. The Sync dialog lists them next to what goes to the tracker. This route only LISTS (ids, titles, versions and the page address); nothing is written to
// Confluence here, and no document text is read. Each page is updated by the person, one by one, through the same preview and confirmation as in the document's menu.
// It also lists what was asked for and waits for a person (#808 slice 4): documents to publish as a new page, and pages to import. Listing creates nothing.
// Only a Creator or Admin who is not a service account sees them (they are the only ones who can publish), and only when Confluence is connected.

const UUID = /^[0-9a-f-]{36}$/i;
const MAX = 200;

type PubRow = { id: string; document_id: string; item_id: string; page_id: string; page_url: string; page_title: string; space_key: string; published_version: number; remote_version: number | null; sync_direction?: SyncDirection };
/** Reading the page's version costs one call each: at most this many per request, a few at a time; the rest are reported as not checked. */
const MAX_READS = 25;
const PARALLEL = 5;
type DocRow = { id: string; title: string; version: number };
type ItemRow = { id: string; tenant_id: string; item_code: string; initiative_name: string };

type Db = Awaited<ReturnType<typeof createClient>>;

/** The open requests to publish a document or to import a page, for these initiatives. Ids, titles and addresses only, never a document's text. */
async function openRequests(supabase: Db, tenantId: string, items: ItemRow[]) {
  const ids = items.map((i) => i.id);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const [pub, imp] = await Promise.all([
    supabase.from("item_document_publish_requests").select("document_id, item_id, space_key, parent_url, page_title, sync_mode").eq("tenant_id", tenantId).in("item_id", ids),
    supabase.from("item_confluence_read_requests").select("id, item_id, page_url, doc_kind, sync_mode, sync_direction").eq("tenant_id", tenantId).eq("kind", "import").in("item_id", ids),
  ]);
  const publish = (pub.data ?? []) as { document_id: string; item_id: string; space_key: string | null; parent_url: string | null; page_title: string | null; sync_mode: "once" | "sync" }[];
  const { data: docs } = publish.length ? await supabase.from("item_documents").select("id, title, kind").in("id", publish.map((p) => p.document_id)) : { data: [] };
  const docById = new Map(((docs ?? []) as { id: string; title: string; kind: string }[]).map((d) => [d.id, d]));
  return [
    ...publish.flatMap((p) => {
      const d = docById.get(p.document_id);
      const it = itemById.get(p.item_id);
      if (!d || !it) return [];
      // the title the document's own publish dialog offers when the request names none
      const pageTitle = p.page_title ?? ([docKindLabel(d.kind), it.item_code, it.initiative_name].filter(Boolean).join(" - ").slice(0, 255) || d.title);
      return [{ kind: "publish" as const, key: `publish:${d.id}`, documentId: d.id, itemId: it.id, code: it.item_code, itemName: it.initiative_name, title: d.title, pageTitle, spaceKey: p.space_key, parentUrl: p.parent_url, mode: p.sync_mode }];
    }),
    ...((imp.data ?? []) as { id: string; item_id: string; page_url: string; doc_kind: string | null; sync_mode: "once" | "sync"; sync_direction: SyncDirection }[]).flatMap((r) => {
      const it = itemById.get(r.item_id);
      return it ? [{ kind: "import" as const, key: `import:${r.id}`, itemId: it.id, code: it.item_code, itemName: it.initiative_name, pageUrl: r.page_url, docKind: r.doc_kind, mode: r.sync_mode, direction: r.sync_direction }] : [];
    }),
  ].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }) || a.key.localeCompare(b.key));
}

export async function GET(request: Request): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return json({ error: "Sign in first." }, 401);
  const ids = [...new Set((new URL(request.url).searchParams.get("items") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (ids.length === 0 || ids.length > MAX || !ids.every((i) => UUID.test(i))) return json({ error: `Give 1 to ${MAX} initiative ids.` }, 400);

  const { data: items } = await supabase.from("items").select("id, tenant_id, item_code, initiative_name").in("id", ids).is("deleted_at", null);
  const itemRows = (items ?? []) as ItemRow[];
  const tenants = [...new Set(itemRows.map((i) => i.tenant_id))];
  const none = json({ available: false, documents: [] });
  if (tenants.length !== 1) return none;
  const tenantId = tenants[0]!;
  const { data: me } = await supabase.from("tenant_members").select("role, is_service_account").eq("tenant_id", tenantId).eq("user_id", auth.user.id).maybeSingle();
  if (!(me && (me.role === "creator" || me.role === "admin") && !me.is_service_account)) return none;
  const site = await confluenceSiteFor(tenantId);
  if (!site) return none;

  const { data: pubs } = await supabase.from("item_document_pages").select("id, document_id, item_id, page_id, page_url, page_title, space_key, published_version, remote_version, sync_direction")
    .eq("tenant_id", tenantId).in("item_id", itemRows.map((i) => i.id)).eq("sync_mode", "sync").is("unlinked_at", null);
  const pubRows = (pubs ?? []) as PubRow[];
  const requests = await openRequests(supabase, tenantId, itemRows);
  if (pubRows.length === 0) return json({ available: true, documents: [], requests });
  const { data: docs } = await supabase.from("item_documents").select("id, title, version").in("id", pubRows.map((p) => p.document_id));
  const docById = new Map(((docs ?? []) as DocRow[]).map((d) => [d.id, d]));
  const itemById = new Map(itemRows.map((i) => [i.id, i]));
  const call = confluenceRequest(site.connectionId, site.siteId);
  // what each link needs (issue #714 slice 2): a write-only link needs no call; the others read the page's version, a few at a time
  let reads = 0;
  let unchecked = 0;
  const states = new Map<string, { state: SyncState; pageVersion: number | "missing" | null }>();
  const queue = pubRows.filter((p) => docById.has(p.document_id));
  const work = async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const direction = p.sync_direction ?? "to_confluence";
      const doc = docById.get(p.document_id)!;
      if (direction !== "to_confluence") { if (reads >= MAX_READS) { unchecked += 1; continue; } reads += 1; }
      states.set(p.id, await documentSyncState(call, site.siteUrl, { direction, pageId: p.page_id, publishedVersion: p.published_version, remoteVersion: p.remote_version }, doc.version));
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, work));
  const documents = pubRows.flatMap((p) => {
    const d = docById.get(p.document_id);
    const it = itemById.get(p.item_id);
    const st = states.get(p.id);
    if (!d || !it || !st || st.state === "in_step" || st.state === "unknown") return [];
    return [{ id: d.id, itemId: it.id, code: it.item_code, itemName: it.initiative_name, title: d.title, version: d.version, publishedVersion: p.published_version, pageTitle: p.page_title, pageUrl: p.page_url, spaceKey: p.space_key, direction: p.sync_direction ?? "to_confluence", state: st.state, pageVersion: st.pageVersion }];
  }).sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }) || a.title.localeCompare(b.title));
  return json({ available: true, documents, unchecked, requests });
}
