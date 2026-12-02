import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #219 (R-111) phase 1: platform admin access. Two tenants everywhere (rule 1); a platform admin is never a member.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let pat: string; // the platform admin (the product owner)
let item: { id: string; home_project_id: string };

const asPat = <T,>(fn: Parameters<TestDb["asUser"]>[1], o?: Parameters<TestDb["asUser"]>[2]) => db.asUser(pat, fn as never, o) as Promise<T>;
const enter = (tenant: string, reason = "support ticket") =>
  db.asUser(pat, async (q) => (await q("select * from public.platform_enter_account($1, $2)", [tenant, reason])).rows[0], { commit: true });
const reset = async () => {
  await db.admin.query("update platform.admins set access_level = null");
  await db.admin.query("update platform.settings set default_access_level = 'read_write'");
  await db.admin.query("delete from platform.account_overrides");
  await db.admin.query("update platform.entries set left_at = now() where left_at is null");
  await db.admin.query("update auth.users set last_sign_in_at = now() where id = $1", [pat]);
};

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  pat = await createUser(db, "pat@platform.test");
  await db.admin.query(`update auth.users set raw_user_meta_data = '{"full_name":"Pat Owner"}', last_sign_in_at = now() where id = $1`, [pat]);
  await db.admin.query("insert into platform.admins (user_id) values ($1)", [pat]);
  await db.admin.query(`update auth.users set raw_user_meta_data = '{"full_name":"Alice Admin"}' where id = $1`, [f.alice]);
  item = (await db.admin.query("select id, home_project_id from public.items where tenant_id = $1 limit 1", [f.tenantA])).rows[0];
});
afterAll(async () => {
  await db.close();
});

describe("who can use the platform functions (FR-5.3: no leakage)", () => {
  it("ordinary users, including workspace admins, are refused every platform function", async () => {
    for (const sql of [
      "select * from public.platform_accounts()",
      "select * from public.platform_config()",
      "select * from public.platform_admin_list()",
      "select * from public.platform_audit_search()",
      "select * from public.platform_config_log()",
      "select * from public.platform_email_stats()",
      "select * from public.platform_email_open_stats()",
      "select * from public.platform_usage_stats()",
      "select * from public.platform_email_statuses()",
      "select public.platform_email_set_status('app.invitation', 'paused')",
      "select public.email_template_status('app.invitation')",
      "select * from public.platform_email_versions('app.invitation')",
      "select public.platform_email_save_draft('app.invitation', 's', '', 'h', 'b', null, '')",
      "select public.platform_email_publish('app.invitation')",
      "select public.platform_email_restore('app.invitation', 1)",
      "select public.platform_email_discard_draft('app.invitation')",
      "select * from public.email_template_override('app.invitation')",
      `select public.platform_enter_account('${f.tenantA}')`,
      "select public.platform_set_default_level('read_only')",
      `select public.platform_set_account_level('${f.tenantA}', 'read_only')`,
      "select public.platform_set_admin('dave@example.test', true)",
    ]) {
      expect(await errorCode(db.asUser(f.alice, (q) => q(sql))), sql).toBe("42501");
    }
    expect((await db.asUser(f.alice, async (q) => (await q("select public.platform_is_admin() v")).rows[0].v))).toBe(false);
  });

  it("the platform tables are not reachable through the API roles", async () => {
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from platform.admins")))).toBe("42501");
    expect(await errorCode(db.asUser(pat, (q) => q("select * from platform.entries")))).toBe("42501");
    expect(await errorCode(db.asUser(pat, (q) => q("insert into platform.admins (user_id) values ($1)", [f.dave])))).toBe("42501");
  });

  it("a platform admin who has not entered an account sees none of its data (access is by entry, not blanket)", async () => {
    await reset();
    await asPat(async (q) => {
      for (const t of ["tenants", "projects", "items", "tenant_members", "audit_log"]) {
        expect((await q(`select 1 from public.${t}`)).rows, t).toHaveLength(0);
      }
    });
  });
});

describe("All accounts console (FR-2.2)", () => {
  it("lists every account with plan, owner, counts and last activity; search filters by name", async () => {
    const rows = await asPat<{ name: string; plan: string; owner_email: string; member_count: number; project_count: number; last_activity: string }[]>(
      async (q) => (await q("select * from public.platform_accounts()")).rows);
    expect(rows.map((r) => r.name).sort()).toEqual(expect.arrayContaining(["Tenant A", "Tenant B"]));
    const a = rows.find((r) => r.name.startsWith("Tenant A"))!;
    expect(a).toMatchObject({ plan: "Trial", owner_email: "alice@example.test", member_count: 2, project_count: 1 });
    expect(a.last_activity).toBeTruthy();
    const hit = await asPat<{ name: string }[]>(async (q) => (await q("select * from public.platform_accounts('Tenant B')")).rows);
    expect(hit.map((r) => r.name)).toEqual(["Tenant B"]);
  });
});

describe("read & write by default (FR-2.4, acceptance 2 and 4)", () => {
  it("entering requires a recent sign-in in write mode (FR-5.2)", async () => {
    await reset();
    await db.admin.query("update auth.users set last_sign_in_at = now() - interval '2 hours' where id = $1", [pat]);
    expect(await errorCode(db.asUser(pat, (q) => q("select * from public.platform_enter_account($1, 'x')", [f.tenantA])))).toBe("PV020");
    await db.admin.query("update auth.users set last_sign_in_at = now() where id = $1", [pat]);
    const e = await enter(f.tenantA);
    expect(e.access_level).toBe("read_write");
  });

  it("inside the account the platform admin sees its data and the banner details", async () => {
    await asPat(async (q) => {
      expect((await q("select 1 from public.items where tenant_id = $1", [f.tenantA])).rowCount).toBeGreaterThan(0);
      const b = (await q("select * from public.platform_current_entry()")).rows[0];
      expect(b).toMatchObject({ tenant_id: f.tenantA, access_level: "read_write", admin_name: "Pat Owner", admin_email: "pat@platform.test" });
      // still nothing of the other account
      expect((await q("select 1 from public.items where tenant_id = $1", [f.tenantB])).rows).toHaveLength(0);
      expect((await q("select 1 from public.tenants where id = $1", [f.tenantB])).rows).toHaveLength(0);
    });
  });

  it("edits a project item; the platform's own log shows the platform admin with name, email, role, badge, project, old and new value, and the account's audit log does not (decision 2026-12-02)", async () => {
    await asPat((q) => q("update public.items set initiative_name = 'Edited by platform' where id = $1", [item.id]), { via: "UI", commit: true });
    await db.asUser(f.alice, (q) => q("update public.items set initiative_name = 'Edited by customer admin' where id = $1", [item.id]), { via: "UI", commit: true });
    const rows = (await db.admin.query("select * from (select * from public.audit_log union all select * from platform.staff_audit_log) a where tenant_id = $1 and entity = 'items' and entity_id = $2 and field = 'initiative_name' order by id", [f.tenantA, item.id])).rows.slice(-2);
    // the account's admin sees their own edit, with the value the staff edit left, but not the staff edit
    const visible = await db.asUser(f.alice, async (q) => (await q("select actor_platform_admin, old, new from public.audit_log where entity = 'items' and entity_id = $1 and field = 'initiative_name' order by id", [item.id])).rows);
    expect(visible.some((r) => r.actor_platform_admin)).toBe(false);
    expect(visible.some((r) => r.new === "Edited by platform")).toBe(false);
    expect(rows[0]).toMatchObject({ actor_id: pat, actor_name: "Pat Owner", actor_email: "pat@platform.test", actor_role: "platform_admin", actor_platform_admin: true, project_id: item.home_project_id, new: "Edited by platform", via: "UI" });
    expect(rows[1]).toMatchObject({ actor_id: f.alice, actor_name: "Alice Admin", actor_email: "alice@example.test", actor_role: "admin", actor_platform_admin: false, project_id: item.home_project_id, old: "Edited by platform", new: "Edited by customer admin" });
  });

  it("entering and leaving are logged in the platform's own log, and NOT shown to the account's admin (decision 2026-12-02)", async () => {
    await asPat((q) => q("select public.platform_leave_account()"), { commit: true });
    const kept = (await db.admin.query("select field, actor_name, actor_email, actor_platform_admin from platform.staff_audit_log where tenant_id = $1 and entity = 'platform_access' order by id", [f.tenantA])).rows;
    expect(kept.map((r) => r.field)).toEqual(["entered", "left"]);
    expect(kept[0]).toMatchObject({ actor_name: "Pat Owner", actor_email: "pat@platform.test", actor_platform_admin: true });
    const seen = await db.asUser(f.alice, async (q) => (await q("select 1 from public.audit_log where entity = 'platform_access'")).rows);
    expect(seen).toHaveLength(0);
    const search = await asPat<{ field: string }[]>(async (q) => (await q("select field from public.platform_audit_search($1) where entity = 'platform_access' order by id", [f.tenantA])).rows);
    expect(search.map((r) => r.field)).toEqual(["entered", "left"]);
    // after leaving there is no access any more
    await asPat(async (q) => expect((await q("select 1 from public.items")).rows).toHaveLength(0));
  });

  it("the other account's admin cannot see those entries (isolation)", async () => {
    const rows = await db.asUser(f.bob, async (q) => (await q("select 1 from public.audit_log where entity = 'platform_access'")).rows);
    expect(rows).toHaveLength(0);
  });

  it("entries expire", async () => {
    await reset();
    const e = await enter(f.tenantA);
    await db.admin.query("update platform.entries set expires_at = now() - interval '1 minute' where id = $1", [e.entry_id]);
    await asPat(async (q) => expect((await q("select 1 from public.items")).rows).toHaveLength(0));
    await reset();
  });

  it("entering a second account leaves the first, and logs both", async () => {
    await enter(f.tenantA);
    await enter(f.tenantB);
    const open = (await db.admin.query("select tenant_id from platform.entries where left_at is null")).rows;
    expect(open).toEqual([{ tenant_id: f.tenantB }]);
    expect((await db.admin.query("select count(*)::int n from platform.staff_audit_log where tenant_id = $1 and entity = 'platform_access' and field = 'left'", [f.tenantA])).rows[0].n).toBeGreaterThan(1);
    await reset();
  });
});

describe("hidden admin (acceptance 7)", () => {
  it("is not in the members grid, the directory or the member list while inside the account", async () => {
    await enter(f.tenantA);
    await db.asUser(f.alice, async (q) => {
      expect((await q("select 1 from public.members_grid($1) where user_id = $2 or email = 'pat@platform.test'", [f.tenantA, pat])).rows).toHaveLength(0);
      expect((await q("select 1 from public.tenant_directory($1) where user_id = $2", [f.tenantA, pat])).rows).toHaveLength(0);
      expect((await q("select 1 from public.tenant_members where user_id = $1", [pat])).rows).toHaveLength(0);
    });
    expect((await db.admin.query("select 1 from public.tenant_members where user_id = $1", [pat])).rowCount).toBe(0);
    await reset();
  });
});

describe("configurable access level (FR-2.5, FR-2.6, FR-2.7, acceptance 3)", () => {
  const writeAttempts = [
    ["a table write", (q: (s: string, p?: unknown[]) => Promise<unknown>) => q("update public.items set initiative_name = 'blocked' where id = $1", [item.id])],
    ["an insert", (q: (s: string, p?: unknown[]) => Promise<unknown>) => q("insert into public.projects (tenant_id, name) values ($1, 'Blocked project')", [f.tenantA])],
    ["a delete", (q: (s: string, p?: unknown[]) => Promise<unknown>) => q("delete from public.saved_scope_projects where tenant_id = $1", [f.tenantA])],
    ["a settings change", (q: (s: string, p?: unknown[]) => Promise<unknown>) => q("update public.tenants set name = 'Blocked' where id = $1", [f.tenantA])],
  ] as const;

  async function expectReadOnly() {
    await asPat(async (q) => {
      expect((await q("select 1 from public.items where tenant_id = $1", [f.tenantA])).rowCount).toBeGreaterThan(0); // still sees data
    });
    for (const [label, attempt] of writeAttempts) {
      const code = await errorCode(db.asUser(pat, (q) => attempt(q as never), { via: "UI", commit: true }));
      expect(code, label).toBe("PV021");
    }
    expect((await db.admin.query("select initiative_name from public.items where id = $1", [item.id])).rows[0].initiative_name).not.toBe("blocked");
  }

  it("global read-only: rejected by the server", async () => {
    await reset();
    await asPat((q) => q("select public.platform_set_default_level('read_only')"), { commit: true });
    const e = await enter(f.tenantA);
    expect(e.access_level).toBe("read_only");
    await expectReadOnly();
    await asPat((q) => q("select public.platform_leave_account()"), { commit: true });
  });

  it("the switch takes effect immediately for an open entry", async () => {
    await reset();
    await enter(f.tenantA);
    await asPat((q) => q("update public.items set initiative_name = 'still allowed' where id = $1", [item.id]), { commit: true });
    await asPat((q) => q("select public.platform_set_admin_level($1, 'read_only')", [pat]), { commit: true });
    await expectReadOnly();
  });

  it("per-admin override beats the platform default (read-only admin under a read-write default, and the reverse)", async () => {
    await reset();
    await asPat((q) => q("select public.platform_set_admin_level($1, 'read_only')", [pat]), { commit: true });
    expect((await enter(f.tenantA)).access_level).toBe("read_only");
    await asPat((q) => q("select public.platform_set_default_level('read_only')"), { commit: true });
    await asPat((q) => q("select public.platform_set_admin_level($1, 'read_write')", [pat]), { commit: true });
    expect((await enter(f.tenantA)).access_level).toBe("read_write");
  });

  it("per-account override restricts only that account", async () => {
    await reset();
    await asPat((q) => q("select public.platform_set_account_level($1, 'read_only')", [f.tenantA]), { commit: true });
    expect((await enter(f.tenantA)).access_level).toBe("read_only");
    await expectReadOnly();
    const b = await enter(f.tenantB);
    expect(b.access_level).toBe("read_write");
    expect(await errorCode(asPat((q) => q("select public.platform_set_account_level($1, 'read_write')", [f.tenantA])))).toBe("22023");
  });

  it("writes through a security-definer function are refused too", async () => {
    await reset();
    await asPat((q) => q("select public.platform_set_account_level($1, 'read_only')", [f.tenantA]), { commit: true });
    await enter(f.tenantA);
    const code = await errorCode(db.asUser(pat, (q) => q("select public.touch_membership_login($1)", [f.tenantA])));
    expect(code).toBeNull(); // not a member: touches nothing, and writes nothing
    const res = await errorCode(db.asUser(pat, (q) => q("select * from public.move_item($1, 1)", [item.id]), { commit: true }));
    expect(res).toBeTruthy();
  });

  it("every configuration change is in the log with the admin's name and email, and the account change is in the platform's record of that account, not in the account's audit log", async () => {
    const log = await asPat<{ field: string; actor_name: string; actor_email: string }[]>(async (q) => (await q("select * from public.platform_config_log()")).rows);
    expect(log.map((r) => r.field)).toEqual(expect.arrayContaining(["default_access_level", "admin_access_level", "account_access_level"]));
    expect(log[0]).toMatchObject({ actor_name: "Pat Owner", actor_email: "pat@platform.test" });
    const inTenant = await db.asUser(f.alice, async (q) => (await q("select field, actor_name, actor_email, new from public.audit_log where field = 'account_access_level'")).rows);
    expect(inTenant).toHaveLength(0);
    const kept = (await db.admin.query("select field, actor_name, actor_email, new from platform.staff_audit_log where field = 'account_access_level'")).rows;
    expect(kept.length).toBeGreaterThan(0);
    expect(kept[0]).toMatchObject({ actor_name: "Pat Owner", actor_email: "pat@platform.test", new: "read_only" });
    await reset();
  });
});

describe("carve-outs (CLAUDE.md rule 3 and 10)", () => {
  it("a platform admin cannot change members, roles, Approver or statuses, or invite", async () => {
    await reset();
    await enter(f.tenantA);
    for (const sql of [
      `update public.tenant_members set is_approver = true where tenant_id = '${f.tenantA}'`,
      `update public.tenant_members set role = 'admin' where tenant_id = '${f.tenantA}' and user_id = '${f.carol}'`,
      `delete from public.tenant_members where tenant_id = '${f.tenantA}' and user_id = '${f.carol}'`,
      `insert into public.tenant_members (tenant_id, user_id, role) values ('${f.tenantA}', '${f.dave}', 'viewer')`,
      `insert into public.invitations (tenant_id, email, role, token_hash) values ('${f.tenantA}', 'x@y.test', 'viewer', 'hh')`,
      `select * from public.set_member_status(array(select id from public.tenant_members where user_id = '${f.carol}' and tenant_id = '${f.tenantA}'), 'paused')`,
    ]) {
      const code = await errorCode(db.asUser(pat, (q) => q(sql), { commit: true }));
      expect(code, sql).toBe("PV022");
    }
    expect((await db.admin.query("select count(*)::int n from public.tenant_members where is_approver")).rows[0].n).toBe(0);
    await reset();
  });

  it("a platform admin who is ALSO a member keeps the rights of that membership", async () => {
    await db.admin.query("insert into public.tenant_members (tenant_id, user_id, role) values ($1, $2, 'creator')", [f.tenantB, pat]);
    await asPat((q) => q("select public.platform_set_account_level($1, 'read_only')", [f.tenantB]), { commit: true });
    await enter(f.tenantB);
    await asPat((q) => q("update public.items set initiative_name = 'as a member' where tenant_id = $1", [f.tenantB]), { commit: true });
    const row = (await db.admin.query("select actor_role, actor_platform_admin from public.audit_log where tenant_id = $1 and field = 'initiative_name' order by id desc limit 1", [f.tenantB])).rows[0];
    expect(row).toEqual({ actor_role: "creator", actor_platform_admin: false });
    await db.admin.query("delete from public.tenant_members where tenant_id = $1 and user_id = $2", [f.tenantB, pat]);
    await reset();
  });
});

describe("granting and removing platform admins", () => {
  it("only an active platform admin can; changes are logged; you cannot remove yourself; removal ends open entries", async () => {
    await reset();
    await asPat((q) => q("select public.platform_set_admin('dave@example.test', true)"), { commit: true });
    expect((await db.asUser(f.dave, async (q) => (await q("select public.platform_is_admin() v")).rows[0].v))).toBe(true);
    expect(await errorCode(asPat((q) => q("select public.platform_set_admin('pat@platform.test', false)")))).toBe("PV023");
    await db.admin.query("update auth.users set last_sign_in_at = now() where id = $1", [f.dave]);
    await db.asUser(f.dave, (q) => q("select public.platform_enter_account($1, 'x')", [f.tenantA]), { commit: true });
    await asPat((q) => q("select public.platform_set_admin('dave@example.test', false)"), { commit: true });
    expect((await db.admin.query("select count(*)::int n from platform.entries where user_id = $1 and left_at is null", [f.dave])).rows[0].n).toBe(0);
    expect(await errorCode(db.asUser(f.dave, (q) => q("select * from public.platform_accounts()")))).toBe("42501");
    const log = await asPat<{ field: string }[]>(async (q) => (await q("select * from public.platform_config_log()")).rows);
    expect(log.filter((r) => r.field === "platform_admin")).toHaveLength(2);
  });

  it("the configuration log is append-only", async () => {
    expect(await errorCode(db.admin.query("update platform.config_log set field = 'x'"))).toBeTruthy();
    expect(await errorCode(db.admin.query("delete from platform.config_log"))).toBeTruthy();
  });
});

describe("platform-wide audit log (FR-6.6)", () => {
  it("a platform admin can search every account's log; filters work", async () => {
    const all = await asPat<{ tenant_id: string }[]>(async (q) => (await q("select * from public.platform_audit_search()")).rows);
    expect(new Set(all.map((r) => r.tenant_id))).toEqual(new Set([f.tenantA, f.tenantB]));
    const one = await asPat<{ tenant_id: string; actor_email: string }[]>(async (q) => (await q("select * from public.platform_audit_search($1, 'pat@')", [f.tenantA])).rows);
    expect(one.length).toBeGreaterThan(0);
    expect(one.every((r) => r.tenant_id === f.tenantA && r.actor_email === "pat@platform.test")).toBe(true);
  });
});

describe("deleting an account (typed confirmation)", () => {
  it("is refused to everyone but platform admins, and to a wrong name", async () => {
    await reset();
    expect(await errorCode(db.asUser(f.alice, (q) => q("select public.platform_delete_account($1, 'Tenant A')", [f.tenantA])))).toBe("42501");
    expect(await errorCode(asPat((q) => q("select public.platform_delete_account($1, 'tenant a')", [f.tenantA])))).toBe("PV024");
    expect(await errorCode(asPat((q) => q("select public.platform_delete_account(gen_random_uuid(), 'x')")))).toBe("P0002");
    expect((await db.admin.query("select 1 from public.tenants where id = $1", [f.tenantA])).rowCount).toBe(1);
  });

  it("removes that account and all its data, leaves the other account whole, and logs who did it", async () => {
    const before = (await db.admin.query("select count(*)::int n from public.items where tenant_id = $1", [f.tenantB])).rows[0].n;
    await enter(f.tenantA); // an open entry must not block the cascade
    const name = (await db.admin.query("select name from public.tenants where id = $1", [f.tenantA])).rows[0].name;
    await asPat((q) => q("select public.platform_delete_account($1, $2)", [f.tenantA, name]), { commit: true });
    for (const t of ["tenants", "tenant_members", "projects", "items", "invitations"]) {
      expect((await db.admin.query(`select 1 from public.${t} where ${t === "tenants" ? "id" : "tenant_id"} = $1`, [f.tenantA])).rowCount, t).toBe(0);
    }
    expect((await db.admin.query("select count(*)::int n from public.items where tenant_id = $1", [f.tenantB])).rows[0].n).toBe(before);
    // the members of the deleted account lose it; their other accounts stay
    expect(await db.asUser(f.alice, async (q) => (await q("select 1 from public.tenants")).rowCount)).toBe(0);
    const log = await asPat<{ field: string; actor_email: string; old: { name: string; members: number } }[]>(async (q) => (await q("select * from public.platform_config_log()")).rows);
    expect(log[0]).toMatchObject({ field: "account_deleted", actor_email: "pat@platform.test" });
    expect(log[0].old).toMatchObject({ name, members: 2 });
  });
});

describe("guard coverage", () => {
  it("every public table with a tenant has the read-only guard, so a new table cannot be forgotten", async () => {
    const { rows } = await db.admin.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'audit_log'
          and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = case when c.relname = 'tenants' then 'id' else 'tenant_id' end and not a.attisdropped)
          and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'a_platform_readonly_guard')`);
    expect(rows.map((r) => r.relname)).toEqual([]);
  });
});

describe("platform email stats (issue #370)", () => {
  it("a platform admin sees counts per template and nothing about people, and the log table stays closed", async () => {
    await db.admin.query("insert into public.email_send_log (template_key, status, provider_id) values ('app.access-request', 'delivered', 're_stat_1'), ('app.access-request', 'failed', null), ('auth.sign-in-link', 'sent', 're_stat_2')");
    const rows = await asPat<{ template_key: string }[]>(async (q) => (await q("select * from public.platform_email_stats(30)")).rows);
    const inv = rows.find((r) => r.template_key === "app.access-request")!;
    expect(inv).toMatchObject({ sends: "2", failures: "1", delivered: "1" });
    expect(Object.keys(inv).sort()).toEqual(["bounced", "delivered", "failures", "last_sent", "sends", "template_key"]);
    expect(await errorCode(db.asUser(pat, (q) => q("select * from public.email_send_log")))).toBe("42501");
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from public.email_send_log")))).toBe("42501");
  });
  it("old rows fall outside the window", async () => {
    await db.admin.query("insert into public.email_send_log (template_key, status, created_at) values ('app.link-code', 'sent', now() - interval '40 days')");
    const rows = await asPat<{ template_key: string }[]>(async (q) => (await q("select * from public.platform_email_stats(30)")).rows);
    expect(rows.find((r) => r.template_key === "app.link-code")).toBeUndefined();
  });
});

describe("editable email wording (issue #370 phase 4)", () => {
  const K = "app.access-approved";
  const save = (subject: string, body = "Body text") =>
    asPat<number>(async (q) => (await q("select public.platform_email_save_draft($1, $2, 'Pre', 'Heading', $3, 'Open', 'Note') v", [K, subject, body])).rows[0].v, { commit: true });
  const override = async () => (await db.admin.query("select * from public.email_template_override($1)", [K])).rows;

  it("a draft does not affect sending: only a published version is read by the send path", async () => {
    expect(await save("Draft subject")).toBe(1);
    expect(await override()).toEqual([]);
    const v = await asPat<{ version: number; status: string }[]>(async (q) => (await q("select * from public.platform_email_versions($1)", [K])).rows);
    expect(v).toMatchObject([{ version: 1, status: "draft" }]);
  });
  it("saving again updates the same draft instead of piling up versions", async () => {
    expect(await save("Draft subject 2")).toBe(1);
    const v = await asPat<unknown[]>(async (q) => (await q("select * from public.platform_email_versions($1)", [K])).rows);
    expect(v).toHaveLength(1);
  });
  it("publish makes it the sent wording, supersedes the one before, and is in the platform audit log", async () => {
    await asPat((q) => q("select public.platform_email_publish($1)", [K]), { commit: true });
    expect(await override()).toMatchObject([{ subject: "Draft subject 2", button: "Open" }]);
    await save("Second subject", "Second body");
    await asPat((q) => q("select public.platform_email_publish($1)", [K]), { commit: true });
    expect(await override()).toMatchObject([{ subject: "Second subject" }]);
    const v = await asPat<{ version: number; status: string; published_by_name: string }[]>(async (q) => (await q("select * from public.platform_email_versions($1)", [K])).rows);
    expect(v.map((r) => [r.version, r.status])).toEqual([[2, "published"], [1, "superseded"]]);
    expect(v[0]!.published_by_name).toBe("Pat Owner");
    const log = await asPat<{ field: string; new: { template: string; version: number } }[]>(async (q) => (await q("select * from public.platform_config_log()")).rows);
    expect(log.filter((r) => r.field === "email_template_publish").map((r) => r.new)).toEqual(expect.arrayContaining([{ template: K, version: 1 }, { template: K, version: 2 }]));
  });
  it("restore creates a new published version with the old wording, keeps the history, and is in the audit log", async () => {
    const n = await asPat<number>(async (q) => (await q("select public.platform_email_restore($1, 1) v", [K])).rows[0].v, { commit: true });
    expect(n).toBe(3);
    expect(await override()).toMatchObject([{ subject: "Draft subject 2" }]);
    const v = await asPat<{ version: number; status: string; restored_from: number | null }[]>(async (q) => (await q("select * from public.platform_email_versions($1)", [K])).rows);
    expect(v.map((r) => [r.version, r.status, r.restored_from])).toEqual([[3, "published", 1], [2, "superseded", null], [1, "superseded", null]]);
    const log = await asPat<{ field: string; new: { restored_from?: number } }[]>(async (q) => (await q("select * from public.platform_config_log()")).rows);
    expect(log.some((r) => r.field === "email_template_restore" && r.new.restored_from === 1)).toBe(true);
  });
  it("refuses to publish without a draft and to restore a version that does not exist", async () => {
    expect(await errorCode(asPat((q) => q("select public.platform_email_publish($1)", [K])))).toBe("22023");
    expect(await errorCode(asPat((q) => q("select public.platform_email_restore($1, 99)", [K])))).toBe("22023");
  });
  it("nobody signed in can read the published wording or the table, not even a platform admin through the API", async () => {
    expect(await errorCode(db.asUser(pat, (q) => q("select * from public.email_template_override($1)", [K])))).toBe("42501");
    expect(await errorCode(db.asUser(pat, (q) => q("select * from platform.email_template_versions")))).toBe("42501");
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from platform.email_template_versions")))).toBe("42501");
  });
  it("test sends are left out of the 30-day counts", async () => {
    await db.admin.query("insert into public.email_send_log (template_key, status, is_test, actor_id) values ('app.link-code', 'sent', true, $1)", [pat]);
    const rows = await asPat<{ template_key: string }[]>(async (q) => (await q("select * from public.platform_email_stats(30)")).rows);
    expect(rows.find((r) => r.template_key === "app.link-code")).toBeUndefined();
  });
});

describe("email open tracking and usage numbers (issue #634)", () => {
  const pixelRow = async (ageSeconds: number, tracked = true) =>
    (await db.admin.query(
      "insert into public.email_send_log (template_key, status, open_tracked, created_at) values ('app.welcome-personal', 'sent', $1, now() - make_interval(secs => $2)) returning id",
      [tracked, ageSeconds],
    )).rows[0].id as string;

  it("an open is counted once seen, first time kept, and only the server can record it", async () => {
    const id = await pixelRow(120);
    await db.asService((q) => q("select public.record_email_open($1)", [id]), { commit: true });
    await db.asService((q) => q("select public.record_email_open($1)", [id]), { commit: true });
    const row = (await db.admin.query("select open_count, first_opened_at from public.email_send_log where id = $1", [id])).rows[0];
    expect(row.open_count).toBe(2);
    expect(row.first_opened_at).not.toBeNull();
    expect(await errorCode(db.asUser(f.alice, (q) => q("select public.record_email_open($1)", [id])))).toBe("42501");
    expect(await errorCode(db.asUser(pat, (q) => q("select public.record_email_open($1)", [id])))).toBe("42501");
  });

  it("an open in the first 30 seconds, or on an email that carried no image, is not counted", async () => {
    const early = await pixelRow(5);
    const untracked = await pixelRow(120, false);
    await db.asService((q) => q("select public.record_email_open($1)", [early]), { commit: true });
    await db.asService((q) => q("select public.record_email_open($1)", [untracked]), { commit: true });
    const rows = (await db.admin.query("select open_count, first_opened_at from public.email_send_log where id = any($1)", [[early, untracked]])).rows;
    expect(rows.every((r) => r.open_count === 0 && r.first_opened_at === null)).toBe(true);
  });

  it("platform admins see only counts per template: no person, no address", async () => {
    const id = await pixelRow(300);
    await db.asService((q) => q("select public.record_email_open($1)", [id]), { commit: true });
    const rows = await asPat<{ template_key: string; tracked: string; opened: string }[]>(async (q) => (await q("select * from public.platform_email_open_stats(30)")).rows);
    const w = rows.find((r) => r.template_key === "app.welcome-personal")!;
    expect(Number(w.tracked)).toBeGreaterThanOrEqual(1);
    expect(Number(w.opened)).toBeGreaterThanOrEqual(1);
    expect(Object.keys(w).sort()).toEqual(["opened", "template_key", "tracked"]);
  });

  it("usage is counts per workspace: distinct people and changes, never who", async () => {
    const rows = await asPat<{ tenant_id: string; tenant_name: string; people: string; changes: string; last_change: string | null }[]>(
      async (q) => (await q("select * from public.platform_usage_stats(30)")).rows,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(Object.keys(rows[0]!).sort()).toEqual(["changes", "last_change", "people", "tenant_id", "tenant_name"]);
    for (const r of rows) expect(Number(r.people)).toBeLessThanOrEqual(Number(r.changes));
  });
});

describe("email status: Active or Paused (issue #634)", () => {
  it("no row until someone switches it; the server reads it, nobody signed in can", async () => {
    expect((await db.asService(async (q) => (await q("select public.email_template_status('app.access-approved') s")).rows[0].s))).toBeNull();
    expect(await errorCode(db.asUser(f.alice, (q) => q("select public.email_template_status('app.access-approved')")))).toBe("42501");
  });

  it("a platform admin switches an email, it is logged with old and new state, and the server then reads the new state", async () => {
    await asPat(async (q) => { await q("select public.platform_email_set_status('app.access-approved', 'paused')"); }, { commit: true });
    expect((await db.asService(async (q) => (await q("select public.email_template_status('app.access-approved') s")).rows[0].s))).toBe("paused");
    await asPat(async (q) => { await q("select public.platform_email_set_status('app.access-approved', 'active')"); }, { commit: true });
    expect((await db.asService(async (q) => (await q("select public.email_template_status('app.access-approved') s")).rows[0].s))).toBe("active");
    const log = (await db.admin.query("select old, new from platform.config_log where field = 'email_template_status' order by id desc limit 2")).rows;
    expect(log[0].new).toMatchObject({ template: "app.access-approved", status: "active" });
    expect(log[0].old).toMatchObject({ status: "paused" });
    expect(log[1].new).toMatchObject({ status: "paused" });
    const rows = await asPat<{ template_key: string; status: string }[]>(async (q) => (await q("select * from public.platform_email_statuses()")).rows);
    expect(rows.find((r) => r.template_key === "app.access-approved")!.status).toBe("active");
  });

  it("only active or paused is accepted, and the table is closed to the API roles", async () => {
    expect(await errorCode(asPat((q) => q("select public.platform_email_set_status('app.invitation', 'maybe')")))).toBe("22023");
    expect(await errorCode(db.asUser(pat, (q) => q("select * from platform.email_template_status")))).toBe("42501");
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from platform.email_template_status")))).toBe("42501");
  });
});
