import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #768: plans as data, limits tracked first and enforced later. Two workspaces (rule 1).
const DENIED = "42501";
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let pat: string;
const asPat = (sql: string, params: unknown[] = []) => db.asUser(pat, (q) => q(sql, params), { commit: true });
const planId = async (name: string) => (await db.admin.query("select id from platform.plans where name = $1", [name])).rows[0].id as string;
const has = async (user: string, tenant: string, feature = "branding") =>
  db.asUser(user, async (q) => (await q("select public.tenant_has_feature($1, $2) as v", [tenant, feature])).rows[0].v as boolean);
const state = async (user: string, tenant: string, feature: string) =>
  db.asUser(user, async (q) => (await q("select public.tenant_feature_state($1, $2) as v", [tenant, feature])).rows[0].v as Record<string, unknown> | null);

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  pat = await createUser(db, "pat-plans@platform.test");
  await db.admin.query("insert into platform.admins (user_id) values ($1)", [pat]);
});
afterAll(async () => { await db.close(); });

describe("entitlements engine", () => {
  it("seeds four plans, puts every workspace on one, and changes nothing for anybody (everything is tracked)", async () => {
    expect((await db.admin.query("select name from platform.plans order by sort")).rows.map((r) => r.name)).toEqual(["Trial", "Team", "Business", "Enterprise"]);
    expect((await db.admin.query("select count(*)::int as n from public.tenants where plan_id is null")).rows[0].n).toBe(0);
    expect((await db.admin.query("select count(*)::int as n from public.tenants t where not exists (select 1 from platform.resolved_entitlements r where r.tenant_id = t.id)")).rows[0].n).toBe(0);
    expect(await has(f.alice, f.tenantA)).toBe(true);
    expect(await has(f.bob, f.tenantB)).toBe(true);
    expect(await state(f.alice, f.tenantA, "branding")).toMatchObject({ enabled: true, mode: "track", blocked: false });
    expect(await state(f.alice, f.tenantA, "never_configured")).toMatchObject({ enabled: true, mode: "track", blocked: false });
  });

  it("platform staff change one workspace's plan by name; the label and the link move together; it is logged; an unknown plan is refused", async () => {
    await asPat("select public.platform_set_plan($1, 'business')", [f.tenantA]);
    const t = (await db.admin.query("select plan, plan_id from public.tenants where id = $1", [f.tenantA])).rows[0];
    expect(t).toMatchObject({ plan: "Business", plan_id: await planId("Business") });
    expect((await db.admin.query("select plan from public.tenants where id = $1", [f.tenantB])).rows[0].plan).not.toBe("Business");
    expect(await errorCode(asPat("select public.platform_set_plan($1, 'Platinum')", [f.tenantA]))).toBe("P0002");
    expect((await db.admin.query("select new from platform.config_log where field = 'plan' and target_tenant = $1 order by at desc limit 1", [f.tenantA])).rows[0].new).toBe("Business");
  });

  it("a plan row in 'hard' mode and off blocks only workspaces on that plan; 'track' never blocks", async () => {
    const business = await planId("Business");
    await asPat("select public.platform_set_plan_entitlement($1, 'branding', false, null, 'track')", [business]);
    expect(await has(f.alice, f.tenantA)).toBe(true); // off but only tracked
    await asPat("select public.platform_set_plan_entitlement($1, 'branding', false, null, 'hard')", [business]);
    expect(await has(f.alice, f.tenantA)).toBe(false);
    expect(await state(f.alice, f.tenantA, "branding")).toMatchObject({ enabled: false, mode: "hard", blocked: true });
    expect(await has(f.bob, f.tenantB)).toBe(true); // the other workspace is on another plan
  });

  it("an account exception wins over its plan, and an expired one falls back to the plan", async () => {
    await asPat("select public.platform_set_account_entitlement($1, 'branding', true, null, 'hard', now() + interval '30 days', 'buyer demo')", [f.tenantA]);
    expect(await has(f.alice, f.tenantA)).toBe(true);
    // time passes: the exception's end date and the cache's valid_until are now both in the past
    await db.admin.query("update platform.account_entitlements set expires_at = now() - interval '1 minute' where tenant_id = $1", [f.tenantA]);
    await db.admin.query("update platform.resolved_entitlements set valid_until = now() - interval '1 minute' where tenant_id = $1", [f.tenantA]);
    expect(await has(f.alice, f.tenantA)).toBe(false); // the cache is past valid_until, so it is computed live and the exception no longer counts
    await asPat("select public.platform_clear_account_entitlement($1, 'branding')", [f.tenantA]);
    expect((await db.admin.query("select count(*)::int as n from platform.account_entitlements where tenant_id = $1", [f.tenantA])).rows[0].n).toBe(0);
    expect((await db.admin.query("select field from platform.config_log where target_tenant = $1 and field like 'account_entitlement:%'", [f.tenantA])).rows.length).toBeGreaterThanOrEqual(2);
  });

  it("limits come back per workspace; a member cannot read another workspace's state", async () => {
    await asPat("select public.platform_set_account_entitlement($1, 'max_projects', true, 3, 'track', null, null)", [f.tenantB]);
    const limit = (user: string, tenant: string) => db.asUser(user, async (q) => (await q("select public.tenant_limit($1, 'max_projects') as v", [tenant])).rows[0].v as number | null);
    expect(await limit(f.bob, f.tenantB)).toBe(3);
    expect(await limit(f.alice, f.tenantA)).toBeNull();
    expect(await limit(f.alice, f.tenantB)).toBeNull();
    expect(await state(f.alice, f.tenantB, "max_projects")).toBeNull();
  });

  it("workspace admins and members cannot read or change plans", async () => {
    const business = await planId("Business");
    for (const sql of [
      "select * from public.platform_plans()",
      `select * from public.platform_plan_entitlements('${business}')`,
      `select public.platform_set_plan_entitlement('${business}', 'branding', true, null, 'track')`,
      `select public.platform_set_account_entitlement('${f.tenantA}', 'branding', true, null, 'track', null, null)`,
      `select public.platform_clear_account_entitlement('${f.tenantA}', 'branding')`,
      `select public.platform_set_plan('${f.tenantA}', 'Team')`,
    ]) expect(await errorCode(db.asUser(f.alice, (q) => q(sql), { commit: true }))).toBe(DENIED);
    expect(await errorCode(db.asUser(f.alice, (q) => q("update public.tenants set plan_id = null where id = $1", [f.tenantA]), { commit: true }))).toBe(DENIED);
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from platform.plans")))).not.toBeNull();
  });

  it("a new workspace starts on Trial with a resolved row", async () => {
    const t = (await db.admin.query("insert into public.tenants (name) values ('Fresh Co') returning id, plan_id")).rows[0];
    expect(t.plan_id).toBe(await planId("Trial"));
    expect((await db.admin.query("select features -> 'branding' ->> 'mode' as m from platform.resolved_entitlements where tenant_id = $1", [t.id])).rows[0].m).toBe("track");
  });
});
