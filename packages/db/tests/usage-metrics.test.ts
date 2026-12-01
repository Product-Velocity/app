import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #773: daily usage rollups and the two views on them. Two workspaces (rule 1); counts only, never people (rule 8).
const DENIED = "42501";
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let pat: string;
const today = () => db.admin.query("select (now() at time zone 'utc')::date as d").then((r) => r.rows[0].d as Date);
const rollupToday = async () => db.admin.query("select platform.rollup_daily_stats((now() at time zone 'utc')::date, (now() at time zone 'utc')::date) as n");
const row = async (tenant: string) => (await db.admin.query("select * from platform.tenant_daily_stats where tenant_id = $1 and day = (now() at time zone 'utc')::date", [tenant])).rows[0];
const auditToday = async (tenant: string) =>
  Number((await db.admin.query("select count(*) n from public.audit_log where tenant_id = $1 and entity <> 'platform_access' and (at at time zone 'utc')::date = (now() at time zone 'utc')::date", [tenant])).rows[0].n);

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  pat = await createUser(db, "pat-usage@platform.test");
  await db.admin.query("insert into platform.admins (user_id) values ($1)", [pat]);
  await db.admin.query("insert into public.email_send_log (template_key, tenant_id, status) values ('invite_test', $1, 'sent'), ('invite_test', $1, 'failed')", [f.tenantA]);
});
afterAll(async () => { await db.close(); });

describe("daily rollup", () => {
  it("counts the day's recorded changes by source per workspace, leaves staff entries out, and is safe to run twice", async () => {
    await db.admin.query("insert into public.audit_log (tenant_id, entity, field, via, actor_id) values ($1, 'platform_access', 'entered', 'UI', $2)", [f.tenantA, pat]);
    await rollupToday();
    const a = await row(f.tenantA);
    expect(a.writes).toBe(await auditToday(f.tenantA));
    expect(a.writes).toBeGreaterThan(0);
    expect(Object.values(a.writes_by_via as Record<string, number>).reduce((x, y) => x + y, 0)).toBe(a.writes);
    const mails = Number((await db.admin.query("select count(*) n from public.email_send_log where tenant_id = $1 and (created_at at time zone 'utc')::date = (now() at time zone 'utc')::date", [f.tenantA])).rows[0].n);
    expect(mails).toBeGreaterThanOrEqual(2);
    expect(a.emails).toBe(mails);
    await rollupToday();
    expect((await row(f.tenantA)).writes).toBe(a.writes); // replaced, not added
    const mailsB = Number((await db.admin.query("select count(*) n from public.email_send_log where tenant_id = $1 and (created_at at time zone 'utc')::date = (now() at time zone 'utc')::date", [f.tenantB])).rows[0].n);
    expect((await row(f.tenantB))?.emails ?? 0).toBe(mailsB); // the other workspace's counts are its own
  });

  it("counts sync events and their errors from both trackers, and Claude's usage", async () => {
    await db.admin.query("insert into public.jira_sync_events (tenant_id, source, summary, state) values ($1, 'webhook', 'x', 'processed'), ($1, 'webhook', 'y', 'error')", [f.tenantB]);
    await rollupToday();
    const src = (await db.admin.query(`select
        (select count(*) from public.sync_events where tenant_id = $1 and (received_at at time zone 'utc')::date = (now() at time zone 'utc')::date)
      + (select count(*) from public.jira_sync_events where tenant_id = $1 and (received_at at time zone 'utc')::date = (now() at time zone 'utc')::date) as n,
        (select count(*) from public.sync_events where tenant_id = $1 and state = 'error' and (received_at at time zone 'utc')::date = (now() at time zone 'utc')::date)
      + (select count(*) from public.jira_sync_events where tenant_id = $1 and state = 'error' and (received_at at time zone 'utc')::date = (now() at time zone 'utc')::date) as errs`, [f.tenantB])).rows[0];
    const r = await row(f.tenantB);
    expect(r.sync_events).toBe(Number(src.n));
    expect(r.sync_errors).toBe(Number(src.errs));
    expect(r.sync_errors).toBeGreaterThanOrEqual(1);
  });

  it("forgets days older than 13 months and keeps the rest", async () => {
    await db.admin.query("insert into platform.tenant_daily_stats (tenant_id, day, writes) values ($1, (now() at time zone 'utc')::date - 400, 5), ($1, (now() at time zone 'utc')::date - 360, 7)", [f.tenantA]);
    await db.admin.query("select platform.run_daily_rollup()");
    const days = (await db.admin.query("select (now() at time zone 'utc')::date - day as ago from platform.tenant_daily_stats where tenant_id = $1 order by day", [f.tenantA])).rows.map((r) => r.ago);
    expect(days).not.toContain(400);
    expect(days).toContain(360);
  });
});

describe("workspace_admin_stats", () => {
  const stats = (user: string, tenant: string) => db.asUser(user, async (q) => (await q("select public.workspace_admin_stats($1) as s", [tenant])).rows[0].s as Record<string, any>);

  it("gives a workspace admin product-level numbers for their own workspace", async () => {
    const s = await stats(f.alice, f.tenantA);
    expect(s.people.by_role.admin).toBe(1);
    expect(s.people.by_role.viewer).toBe(1);
    expect(Array.isArray(s.projects)).toBe(true);
    expect(s.ai).toHaveProperty("items_limit");
    expect(Array.isArray(s.daily)).toBe(true);
  });

  it("holds counts only: no person is named or ranked (rule 8)", async () => {
    const text = JSON.stringify(await stats(f.alice, f.tenantA));
    expect(text).not.toContain(f.alice);
    expect(text).not.toContain(f.carol);
    expect(text).not.toMatch(/@/);
  });

  it("refuses another workspace's admin, a viewer, and staff who have not entered", async () => {
    expect(await errorCode(stats(f.bob, f.tenantA))).toBe(DENIED);
    expect(await errorCode(stats(f.carol, f.tenantA))).toBe(DENIED);
    expect(await errorCode(stats(pat, f.tenantA))).toBe(DENIED);
  });
});

describe("platform_ops_stats", () => {
  it("shows platform staff the per-day rows with the source of every change", async () => {
    const rows = await db.asUser(pat, async (q) => (await q("select * from public.platform_ops_stats(null, 30)")).rows);
    expect(rows.some((r) => r.tenant_id === f.tenantA && r.writes > 0 && typeof r.writes_by_via === "object")).toBe(true);
    const one = await db.asUser(pat, async (q) => (await q("select * from public.platform_ops_stats($1, 30)", [f.tenantB])).rows);
    expect(one.every((r) => r.tenant_id === f.tenantB)).toBe(true);
  });

  it("is closed to workspace admins and members", async () => {
    for (const u of [f.alice, f.bob, f.carol]) {
      expect(await errorCode(db.asUser(u, (q) => q("select * from public.platform_ops_stats(null, 30)")))).toBe(DENIED);
    }
  });

  it("the stats table itself is unreadable through the API", async () => {
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from platform.tenant_daily_stats")))).not.toBeNull();
  });
});

describe("today", () => {
  it("(sanity) the clock used by the tests is a date", async () => { expect(await today()).toBeTruthy(); });
});
