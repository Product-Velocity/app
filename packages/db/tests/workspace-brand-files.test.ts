import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #750: the PowerPoint and Word themes of the company brand. One of each kind per workspace; written only through the two functions, by a human admin.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let creator: string;
const sha = (c: string) => c.repeat(64);

const set = (user: string, tenant: string, kind: string, path: string, s: string, via = "UI", size = 1200) =>
  db.asUser(user, async (q) => (await q("select public.workspace_brand_file_set($1, $2, $3, $4, $5, $6, $7::jsonb) as old", [tenant, kind, "Brand.pptx", path, s, size, JSON.stringify({ colors: { accent1: "#0b6e4f" }, fonts: { major: "Fraunces", minor: "IBM Plex Sans" } })])).rows[0]!.old as string | null, { commit: true, via });
const remove = (user: string, tenant: string, kind: string, via = "UI") => db.asUser(user, async (q) => (await q("select public.workspace_brand_file_remove($1, $2) as old", [tenant, kind])).rows[0]!.old as string | null, { commit: true, via });
const rows = async (tenant = f.tenantA) => (await db.admin.query("select kind, file_name, storage_path, sha256, size_bytes, theme from public.workspace_brand_files where tenant_id = $1 order by kind", [tenant])).rows;

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  creator = await createUser(db, "theme-creator@example.test");
  await addMember(db, f.alice, f.tenantA, creator, "creator");
});
afterAll(async () => { await db.close(); });

describe("document themes", () => {
  it("an admin sets one theme per kind; a new file replaces the old one and the old path comes back so its bytes can be removed", async () => {
    await db.admin.query("delete from public.workspace_brand_files where tenant_id = $1", [f.tenantA]);
    expect(await set(f.alice, f.tenantA, "pptx", `brand/${f.tenantA}/files/${sha("a")}.pptx`, sha("a"))).toBeNull();
    expect(await set(f.alice, f.tenantA, "docx", `brand/${f.tenantA}/files/${sha("c")}.docx`, sha("c"))).toBeNull();
    expect((await rows()).map((r) => r.kind)).toEqual(["docx", "pptx"]);
    expect(await set(f.alice, f.tenantA, "pptx", `brand/${f.tenantA}/files/${sha("b")}.pptx`, sha("b"))).toBe(`brand/${f.tenantA}/files/${sha("a")}.pptx`);
    expect((await rows()).find((r) => r.kind === "pptx")).toMatchObject({ sha256: sha("b"), file_name: "Brand.pptx", theme: { colors: { accent1: "#0b6e4f" } } });
    expect(await remove(f.alice, f.tenantA, "pptx")).toBe(`brand/${f.tenantA}/files/${sha("b")}.pptx`);
    expect((await rows()).map((r) => r.kind)).toEqual(["docx"]);
  });

  it("refuses a path outside this workspace, a hash that does not match, a wrong kind, and a size out of range", async () => {
    await db.admin.query("delete from public.workspace_brand_files where tenant_id = $1", [f.tenantA]);
    expect(await errorCode(set(f.alice, f.tenantA, "pptx", `brand/${f.tenantB}/files/${sha("a")}.pptx`, sha("a")))).toBe("22023");
    expect(await errorCode(set(f.alice, f.tenantA, "pptx", `brand/${f.tenantA}/files/${sha("b")}.pptx`, sha("a")))).toBe("22023");
    expect(await errorCode(set(f.alice, f.tenantA, "pptx", `brand/${f.tenantA}/files/${sha("a")}.docx`, sha("a")))).toBe("22023");
    expect(await errorCode(set(f.alice, f.tenantA, "xlsx", `brand/${f.tenantA}/files/${sha("a")}.xlsx`, sha("a")))).toBe("22023");
    expect(await errorCode(set(f.alice, f.tenantA, "pptx", `brand/${f.tenantA}/files/${sha("a")}.pptx`, sha("a"), "UI", 0))).toBe("23514");
    expect(await errorCode(set(f.alice, f.tenantA, "pptx", `brand/${f.tenantA}/files/${sha("a")}.pptx`, sha("a"), "UI", 26214401))).toBe("23514");
    expect(await rows()).toEqual([]);
  });

  it("is for a human workspace admin: not Claude, not a creator, not another workspace; and nobody writes the table directly", async () => {
    const path = `brand/${f.tenantA}/files/${sha("a")}.pptx`;
    expect(await errorCode(set(f.alice, f.tenantA, "pptx", path, sha("a"), "MCP"))).toBe("PV004");
    expect(await errorCode(set(creator, f.tenantA, "pptx", path, sha("a")))).toBe("42501");
    expect(await errorCode(set(f.bob, f.tenantA, "pptx", path, sha("a")))).toBe("42501");
    expect(await errorCode(db.asUser(f.alice, (q) => q("insert into public.workspace_brand_files (tenant_id, kind, file_name, storage_path, sha256, size_bytes) values ($1, 'pptx', 'x', $2, $3, 10)", [f.tenantA, path, sha("a")]), { commit: true }))).toBe("42501");
    await set(f.alice, f.tenantA, "pptx", path, sha("a"));
    expect(await errorCode(remove(creator, f.tenantA, "pptx"))).toBe("42501");
    expect(await errorCode(remove(f.alice, f.tenantA, "pptx", "MCP"))).toBe("PV004");
    expect(await errorCode(remove(f.bob, f.tenantA, "pptx"))).toBe("42501");
    expect(await errorCode(db.asUser(f.alice, (q) => q("delete from public.workspace_brand_files where tenant_id = $1", [f.tenantA]), { commit: true }))).toBe("42501");
    expect(await rows()).toHaveLength(1);
  });

  it("every member of the workspace reads it; another workspace sees nothing; changes are audited with who did it", async () => {
    const seen = (user: string) => db.asUser(user, async (q) => Number((await q("select count(*) as n from public.workspace_brand_files where tenant_id = $1", [f.tenantA])).rows[0].n));
    expect(await seen(f.alice)).toBe(1);
    expect(await seen(creator)).toBe(1);
    expect(await seen(f.bob)).toBe(0);
    // the rows made through the functions by a person (the test's own clean-ups as the database owner have no actor)
    const audit = (await db.admin.query("select field, actor_id, via, entity from public.audit_log where entity like 'workspace_brand_files.%' and tenant_id = $1 and actor_id is not null order by id", [f.tenantA])).rows;
    expect(audit.length).toBeGreaterThan(0);
    for (const a of audit) expect(a).toMatchObject({ actor_id: f.alice, via: "UI" });
    expect(audit.map((a) => a.field)).toEqual(expect.arrayContaining(["file_name", "sha256", "size_bytes"]));
  });
});
