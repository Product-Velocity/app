import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #786, decision 2026-12-02-platform-staff-access: staff may change roles in any account; what staff do is recorded in the platform's own log and is not shown to the
// account. Staff still never hold Approver. Two workspaces (rule 1).
const DENIED = "42501";
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let pat: string;
let carolMember: string;
let aliceMember: string;
const asPat = <T,>(fn: Parameters<TestDb["asUser"]>[1], o?: Parameters<TestDb["asUser"]>[2]) => db.asUser(pat, fn as never, o) as Promise<T>;
const setRole = (member: string, role: string) => asPat((q) => q("select public.platform_set_member_role($1, $2)", [member, role]), { commit: true });
const reset = async () => {
  await db.admin.query("update platform.admins set access_level = null");
  await db.admin.query("update platform.settings set default_access_level = 'read_write'");
  await db.admin.query("delete from platform.account_overrides");
  await db.admin.query("update platform.entries set left_at = now() where left_at is null");
  await db.admin.query("update auth.users set last_sign_in_at = now() where id = $1", [pat]);
};
const role = async (member: string) => (await db.admin.query("select role, is_approver from public.tenant_members where id = $1", [member])).rows[0] as { role: string; is_approver: boolean };

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  pat = await createUser(db, "pat-staff@platform.test");
  await db.admin.query("insert into platform.admins (user_id) values ($1)", [pat]);
  carolMember = (await db.admin.query("select id from public.tenant_members where tenant_id = $1 and user_id = $2", [f.tenantA, f.carol])).rows[0].id;
  aliceMember = (await db.admin.query("select id from public.tenant_members where tenant_id = $1 and user_id = $2", [f.tenantA, f.alice])).rows[0].id;
  await reset();
});
afterAll(async () => { await db.close(); });

describe("role changes by staff", () => {
  it("promote a member to Admin and back, in any account, without touching Approver", async () => {
    await setRole(carolMember, "admin");
    expect(await role(carolMember)).toEqual({ role: "admin", is_approver: false });
    await setRole(carolMember, "viewer");
    expect(await role(carolMember)).toEqual({ role: "viewer", is_approver: false });
    expect(await errorCode(setRole(carolMember, "approver"))).toBe("22023");
  });

  it("is recorded in the configuration log and the platform's own audit record, and not in the account's audit log", async () => {
    await setRole(carolMember, "creator");
    expect((await db.admin.query("select new from platform.config_log where field = 'member_role' and target_tenant = $1 order by id desc limit 1", [f.tenantA])).rows[0].new).toMatchObject({ from: "viewer", to: "creator" });
    const kept = (await db.admin.query("select actor_platform_admin from platform.staff_audit_log where tenant_id = $1 and entity = 'tenant_members' and field = 'role' order by id desc limit 1", [f.tenantA])).rows;
    expect(kept).toEqual([{ actor_platform_admin: true }]);
    const seen = await db.asUser(f.alice, async (q) => (await q("select 1 from public.audit_log where entity = 'tenant_members' and field = 'role' and actor_platform_admin")).rows);
    expect(seen).toHaveLength(0);
    await setRole(carolMember, "viewer");
  });

  it("keeps the last admin: the only admin cannot be demoted, even by staff", async () => {
    expect(await errorCode(setRole(aliceMember, "viewer"))).toBe("PV003");
  });

  it("refuses a service account, a read-only account, a stale sign-in and an unknown member", async () => {
    const svc = await createUser(db, "svc-staff@example.test");
    await db.admin.query("insert into public.tenant_members (tenant_id, user_id, role, is_service_account) values ($1, $2, 'creator', true)", [f.tenantA, svc]);
    const svcMember = (await db.admin.query("select id from public.tenant_members where user_id = $1", [svc])).rows[0].id;
    expect(await errorCode(setRole(svcMember, "viewer"))).toBe("PV027");
    expect(await errorCode(setRole("00000000-0000-0000-0000-000000000000", "viewer"))).toBe("P0002");
    await db.admin.query("insert into platform.account_overrides (tenant_id, access_level) values ($1, 'read_only')", [f.tenantA]);
    expect(await errorCode(setRole(carolMember, "creator"))).toBe("PV021");
    await db.admin.query("delete from platform.account_overrides");
    await db.admin.query("update auth.users set last_sign_in_at = now() - interval '1 hour' where id = $1", [pat]);
    expect(await errorCode(setRole(carolMember, "creator"))).toBe("PV020");
    await reset();
    expect((await role(carolMember)).role).toBe("viewer");
  });

  it("is closed to workspace admins and members, and the direct table path is still refused to entered staff", async () => {
    for (const u of [f.alice, f.bob, f.carol]) expect(await errorCode(db.asUser(u, (q) => q("select public.platform_set_member_role($1, 'admin')", [carolMember]), { commit: true }))).toBe(DENIED);
    await asPat((q) => q("select * from public.platform_enter_account($1, 'support')", [f.tenantA]), { commit: true });
    expect(await errorCode(asPat((q) => q("update public.tenant_members set role = 'admin' where id = $1", [carolMember]), { commit: true }))).toBe("PV022");
    await reset();
  });
});

describe("what the account sees, and what the platform keeps", () => {
  it("the account's audit log holds none of the staff's rows, and the platform's search holds all of them", async () => {
    await asPat((q) => q("select * from public.platform_enter_account($1, 'looking')", [f.tenantA]), { commit: true });
    await asPat((q) => q("update public.items set initiative_name = 'Fixed by support' where tenant_id = $1", [f.tenantA]), { via: "UI", commit: true });
    const asAdmin = await db.asUser(f.alice, async (q) => (await q("select entity, actor_platform_admin from public.audit_log")).rows);
    expect(asAdmin.some((r) => r.actor_platform_admin || r.entity === "platform_access")).toBe(false);
    const platform = await asPat<{ entity: string; actor_platform_admin: boolean }[]>(async (q) => (await q("select entity, actor_platform_admin from public.platform_audit_search($1)", [f.tenantA])).rows);
    expect(platform.some((r) => r.entity === "platform_access")).toBe(true);
    expect(platform.some((r) => r.actor_platform_admin && r.entity === "items")).toBe(true);
    await reset();
  });

  it("a member's own audit rows are unchanged, and another workspace's staff rows are not in this one's record", async () => {
    await db.asUser(f.alice, (q) => q("update public.items set initiative_name = 'By the customer' where tenant_id = $1", [f.tenantA]), { via: "UI", commit: true });
    const mine = await db.asUser(f.alice, async (q) => (await q("select 1 from public.audit_log where entity = 'items' and new = '\"By the customer\"'::jsonb")).rows);
    expect(mine.length).toBeGreaterThan(0);
    const other = await db.admin.query("select count(*)::int n from platform.staff_audit_log where tenant_id = $1", [f.tenantB]);
    expect(other.rows[0].n).toBe(0);
  });

  it("the platform's record is unreadable through the API and append-only", async () => {
    expect(await errorCode(db.asUser(f.alice, (q) => q("select * from platform.staff_audit_log")))).toBeTruthy();
    expect(await errorCode(db.admin.query("update platform.staff_audit_log set field = 'x'"))).toBeTruthy();
    expect(await errorCode(db.admin.query("delete from platform.staff_audit_log"))).toBeTruthy();
  });
});
