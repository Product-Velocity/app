import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #790: the plans editor's functions. Two workspaces (rule 1); staff only.
const DENIED = "42501";
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let pat: string;
const asPat = (sql: string, params: unknown[] = []) => db.asUser(pat, (q) => q(sql, params), { commit: true });
const planId = async (name: string) => (await db.admin.query("select id from platform.plans where name = $1", [name])).rows[0]?.id as string;

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  pat = await createUser(db, "pat-editor@platform.test");
  await db.admin.query("insert into platform.admins (user_id) values ($1)", [pat]);
});
afterAll(async () => { await db.close(); });

describe("plan catalog", () => {
  it("creates a plan, rejects a bad key or name or a duplicate, and logs it", async () => {
    const id = (await asPat("select public.platform_create_plan('design_partner', 'Design Partner') as id")).rows[0].id as string;
    expect(await planId("Design Partner")).toBe(id);
    expect(await errorCode(asPat("select public.platform_create_plan('Bad Key', 'X')"))).toBe("22023");
    expect(await errorCode(asPat("select public.platform_create_plan('ok_key', '   ')"))).toBe("22023");
    expect(await errorCode(asPat("select public.platform_create_plan('design_partner', 'Other')"))).toBe("23505");
    expect((await db.admin.query("select new from platform.config_log where field = 'plan_catalog' order by id desc limit 1")).rows.length).toBe(1);
  });

  it("renames a plan and moves the label on every workspace that is on it", async () => {
    const business = await planId("Business");
    await asPat("select public.platform_set_plan($1, 'Business')", [f.tenantA]);
    await asPat("select public.platform_rename_plan($1, 'Business Plus')", [business]);
    expect((await db.admin.query("select plan from public.tenants where id = $1", [f.tenantA])).rows[0].plan).toBe("Business Plus");
    expect((await db.admin.query("select plan from public.tenants where id = $1", [f.tenantB])).rows[0].plan).not.toBe("Business Plus");
    await asPat("select public.platform_rename_plan($1, 'Business')", [business]);
  });

  it("retires and restores a plan; a retired plan cannot be chosen; Trial cannot be retired", async () => {
    const team = await planId("Team");
    await asPat("select public.platform_retire_plan($1, true)", [team]);
    expect(await errorCode(asPat("select public.platform_set_plan($1, 'Team')", [f.tenantB]))).toBe("P0002");
    await asPat("select public.platform_retire_plan($1, false)", [team]);
    await asPat("select public.platform_set_plan($1, 'Team')", [f.tenantB]);
    expect(await errorCode(asPat("select public.platform_retire_plan($1, true)", [await planId("Trial")]))).toBe("22023");
  });
});

describe("account exceptions", () => {
  it("lists only the account's own, current exceptions", async () => {
    await asPat("select public.platform_set_account_entitlement($1, 'branding_voting', false, null, 'hard', now() + interval '10 days', 'demo ends')", [f.tenantA]);
    await asPat("select public.platform_set_account_entitlement($1, 'branding_app', true, null, 'track', null, null)", [f.tenantB]);
    const a = (await db.asUser(pat, (q) => q("select * from public.platform_account_entitlements($1)", [f.tenantA]))).rows;
    expect(a.map((r) => r.feature)).toEqual(["branding_voting"]);
    expect(a[0]).toMatchObject({ enabled: false, mode: "hard", note: "demo ends" });
    await db.admin.query("update platform.account_entitlements set expires_at = now() - interval '1 minute' where tenant_id = $1", [f.tenantA]);
    expect((await db.asUser(pat, (q) => q("select * from public.platform_account_entitlements($1)", [f.tenantA]))).rows).toEqual([]);
    expect(await errorCode(asPat("select * from public.platform_account_entitlements('00000000-0000-0000-0000-000000000000')"))).toBe("P0002");
  });
});

describe("who may use them", () => {
  it("refuses workspace admins and members everywhere", async () => {
    const team = await planId("Team");
    for (const sql of [
      `select * from public.platform_account_entitlements('${f.tenantA}')`,
      "select public.platform_create_plan('sneaky', 'Sneaky')",
      `select public.platform_rename_plan('${team}', 'Mine')`,
      `select public.platform_retire_plan('${team}', true)`,
    ]) {
      for (const u of [f.alice, f.carol]) expect(await errorCode(db.asUser(u, (q) => q(sql), { commit: true }))).toBe(DENIED);
    }
  });
});
