import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #804: company documents sync with Confluence like initiative documents. A link is a person's (PV035 for an assistant); a request may be Claude's.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let creator: string, claudeUser: string;
let doc: string, otherDoc: string;
const claims = { client_id: "client-ws-confluence" };

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  creator = await createUser(db, "wsc-creator@example.test");
  claudeUser = await createUser(db, "wsc-claude@example.test");
  await addMember(db, f.alice, f.tenantA, creator, "creator");
  await addMember(db, f.alice, f.tenantA, claudeUser, "creator");
  await db.asUser(claudeUser, (q) => q("select public.mcp_connect($1, $2, 'Claude')", [f.tenantA, claims.client_id]), { commit: true });
  doc = await db.asUser(creator, async (q) => (await q("insert into public.workspace_documents (tenant_id, kind, title, body) values ($1, 'other', 'Customers', '# Customers') returning id", [f.tenantA])).rows[0].id as string, { commit: true, via: "UI" });
  otherDoc = (await db.admin.query("select id from public.workspace_documents where tenant_id = $1 limit 1", [f.tenantB])).rows[0].id as string;
});
afterAll(async () => { await db.close(); });

const insert = (user: string, table: string, row: Record<string, unknown>, mcp = false) => {
  const cols = Object.keys(row);
  return db.asUser(user, async (q) => (await q(`insert into public.${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(row))).rows[0].id as string, { commit: true, ...(mcp ? { claims } : { via: "UI" }) });
};
const page = (over: Record<string, unknown> = {}) => ({ tenant_id: f.tenantA, document_id: doc, site_id: "s", space_key: "GTM", page_id: "1", page_url: "https://x.test/1", sync_mode: "sync", published_version: 1, ...over });

describe("company documents and Confluence", () => {
  it("a person links a document, both ways by default, audited; an assistant cannot (PV035)", async () => {
    expect(await errorCode(insert(claudeUser, "workspace_document_pages", page(), true))).toBe("PV035");
    const id = await insert(creator, "workspace_document_pages", page());
    expect((await db.admin.query("select sync_direction, created_via, created_by from public.workspace_document_pages where id = $1", [id])).rows[0]).toMatchObject({ sync_direction: "both", created_via: "UI", created_by: creator });
    expect((await db.admin.query("select actor_id, via from public.audit_log where entity = 'workspace_document_pages' and entity_id = $1 limit 1", [id])).rows[0]).toMatchObject({ actor_id: creator, via: "UI" });
    expect(await errorCode(insert(creator, "workspace_document_pages", page({ page_id: "2" })))).toBe("23505");
  });
  it("Claude may ask to publish, import or refresh; the request is recorded as MCP", async () => {
    await insert(claudeUser, "workspace_document_publish_requests", { tenant_id: f.tenantA, document_id: doc, note: "n" }, true);
    await insert(claudeUser, "workspace_confluence_read_requests", { tenant_id: f.tenantA, kind: "import", page_url: "https://x.test/wiki/pages/9" }, true);
    await insert(claudeUser, "workspace_confluence_read_requests", { tenant_id: f.tenantA, kind: "refresh", document_id: doc }, true);
    expect((await db.admin.query("select created_via from public.workspace_confluence_read_requests where tenant_id = $1 and created_by = $2", [f.tenantA, claudeUser])).rows.map((r) => r.created_via)).toEqual(["MCP", "MCP"]);
  });
  it("a row cannot point at another workspace's document (PV036), and another workspace sees nothing", async () => {
    expect(await errorCode(insert(creator, "workspace_document_publish_requests", { tenant_id: f.tenantA, document_id: otherDoc }))).toBe("PV036");
    expect(await errorCode(insert(creator, "workspace_document_pages", page({ document_id: otherDoc })))).toBe("PV036");
    expect((await db.asUser(f.bob, (q) => q("select id from public.workspace_document_pages where tenant_id = $1", [f.tenantA]))).rowCount).toBe(0);
  });
});
