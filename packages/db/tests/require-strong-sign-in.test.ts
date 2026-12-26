import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, createTestDb, createUser, errorCode, hashToken, twoTenantFixture, type TestDb } from "./helpers";

// Issue #810 slice 5: a strong sign-in is required of staff, admins, approvers and, where an admin says so, everybody.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;

const at = (s: number) => Math.floor(Date.now() / 1000) + s;
const session = (method: string, aal = "aal1") => ({ aal, amr: [{ method, timestamp: at(-60) }] });
const [password, google, passkey, code] = [session("password"), session("oauth"), session("passkey"), session("totp", "aal2")];
type Claims = Record<string, unknown>;
const status = (u: string, claims: Claims = password) => db.asUser(u, async (q) => (await q("select * from public.sign_in_status()")).rows[0] as { state: string; due_at: Date | null }, { claims });
const state = async (u: string, claims: Claims = password) => (await status(u, claims)).state;
const gate = (u: string, path: string, claims: Claims = password) =>
  db.asUser(u, async (q) => { await q("select set_config('request.path', $1, true)", [path]); await q("select public.check_request_session()"); return "passed"; }, { claims })
    .catch((e) => ((e as { code?: string }).code === "PGRST" ? JSON.parse((e as Error).message).code : Promise.reject(e)));
const one = <T>(u: string, sql: string, params: unknown[], claims: Claims) => db.asUser(u, async (q) => (await q(sql, params)).rows[0]?.v as T, { claims, commit: true });
const trust = (u: string, id: string, claims: Claims = password, kind = "passkey") => one<boolean>(u, "select public.trust_sign_in_method($1, $2) v", [kind, id], claims);
const addPasskey = async (u: string) => (await db.admin.query("insert into auth.webauthn_credentials (user_id, created_at) values ($1, clock_timestamp()) returning id", [u])).rows[0].id as string;
const codes = Array.from({ length: 10 }, (_, i) => hashToken(`code-${i}`));
const person = () => createUser(db, `${randomUUID()}@example.test`);
const member = async (role: string, t = f.tenantA, by = f.alice) => { const u = await person(); await addMember(db, by, t, u, role as never); return u; };
const since = (u: string, days: number) => db.admin.query("update identity.elevated_since set since = now() - make_interval(days => $2) where user_id = $1", [u, days]);
/** An admin whose 14 days are over. */
const overdue = async () => { const u = await member("admin"); await since(u, 15); return u; };
const days = (d: Date | null) => (d ? Math.round((d.getTime() - Date.now()) / 86_400_000) : null);
const setting = (by: string, t: string, column: string, on: boolean) => db.asUser(by, async (q) => (await q(`update public.tenants set ${column} = $1 where id = $2 returning id`, [on, t])).rowCount, { commit: true });

beforeAll(async () => { db = await createTestDb(); f = await twoTenantFixture(db); });
afterAll(async () => { await db.close(); });

describe("who needs it, and from when", () => {
  it("gives a new admin 14 days with a date to show, then asks them to set it up", async () => {
    const u = await member("admin");
    const s = await status(u);
    expect([s.state, days(s.due_at)]).toEqual(["ok", 14]);
    expect(await gate(u, "/items")).toBe("passed");
    await since(u, 15);
    expect(await state(u)).toBe("setup");
    expect(await gate(u, "/items")).toBe("PV040");
  });

  it("counts from becoming an admin or approver, once: leaving and coming back starts no new 14 days", async () => {
    const u = await member("creator");
    expect(await status(u)).toEqual({ state: "ok", due_at: null });
    await db.admin.query("update public.tenant_members set is_approver = true where user_id = $1", [u]);
    expect(days((await status(u)).due_at)).toBe(14);
    await since(u, 20);
    await db.admin.query("update public.tenant_members set is_approver = false where user_id = $1", [u]);
    expect(await state(u), "no longer an approver").toBe("ok");
    await db.admin.query("update public.tenant_members set role = 'admin' where user_id = $1", [u]);
    expect(await state(u)).toBe("setup");
  });

  it("asks everybody else only where an admin requires it, 14 days after that or after they joined", async () => {
    const [old, other] = [await member("viewer", f.tenantB, f.bob), await member("viewer")];
    await db.admin.query("update public.tenant_members set created_at = now() - interval '90 days' where user_id = $1", [old]);
    expect(await setting(f.bob, f.tenantB, "require_strong_sign_in", true)).toBe(1);
    expect(days((await status(old)).due_at)).toBe(14);
    await db.admin.query("alter table public.tenants disable trigger tenants_stamp_require_strong");
    await db.admin.query("update public.tenants set require_strong_since = now() - interval '15 days' where id = $1", [f.tenantB]);
    await db.admin.query("alter table public.tenants enable trigger tenants_stamp_require_strong");
    expect(await state(old)).toBe("setup");
    expect(days((await status(await member("viewer", f.tenantB, f.bob))).due_at), "joined today").toBe(14);
    expect(await status(other), "the other workspace").toEqual({ state: "ok", due_at: null });
    await setting(f.bob, f.tenantB, "require_strong_sign_in", false);
    expect(await state(old)).toBe("ok");
  });

  it("lets only an admin of that workspace change the rules", async () => {
    const viewer = await member("viewer");
    for (const c of ["require_strong_sign_in", "trust_provider_sign_in"]) {
      expect(await setting(viewer, f.tenantA, c, true)).toBe(0);
      expect(await setting(f.bob, f.tenantA, c, true)).toBe(0);
    }
    expect(await errorCode(db.asUser(f.alice, (q) => q("update public.tenants set require_strong_since = now() + interval '9 years' where id = $1", [f.tenantA])))).toBe("42501");
  });

  it("accepts Google or GitHub only where every workspace that asks for it does, and never for staff", async () => {
    const u = await overdue();
    expect(await state(u, google)).toBe("setup");
    await setting(f.alice, f.tenantA, "trust_provider_sign_in", true);
    expect([await state(u, google), await state(u, password)]).toEqual(["ok", "setup"]);
    await addMember(db, f.bob, f.tenantB, u, "admin");
    expect(await state(u, google)).toBe("setup");
    const staff = await person();
    await addMember(db, f.alice, f.tenantA, staff, "viewer");
    await db.admin.query("insert into platform.admins (user_id) values ($1)", [staff]);
    const due = (await db.admin.query("select identity.strong_sign_in_due($1, $2) d", [staff, google])).rows[0].d as Date;
    expect(due.toISOString()).toBe("2026-12-29T00:00:00.000Z");
    await setting(f.alice, f.tenantA, "trust_provider_sign_in", false);
  });

  it("leaves out service accounts, the exempt review accounts and live assistants", async () => {
    const u = await overdue();
    expect(await state(u, { ...password, client_id: "assistant" })).toBe("ok");
    await db.admin.query("insert into identity.strong_sign_in_exempt values ($1, 'test')", [u]);
    expect(await status(u)).toEqual({ state: "ok", due_at: null });
    const robot = await person();
    await db.admin.query("insert into public.tenant_members (tenant_id, user_id, role, is_service_account) values ($1, $2, 'admin', true)", [f.tenantA, robot]);
    expect(await status(robot)).toEqual({ state: "ok", due_at: null });
  });
});

describe("setting it up, and being asked for it", () => {
  it("reaches only what adds a method, then needs that method", async () => {
    const u = await overdue();
    for (const p of ["sign_in_status", "trust_sign_in_method", "my_trusted_methods", "set_recovery_codes", "recovery_codes_left"]) expect(await gate(u, `/rpc/${p}`)).toBe("passed");
    for (const p of ["/tenant_members", "/rpc/create_tenant", "/rpc/reset_member_two_factor", ""]) expect(await gate(u, p)).toBe("PV040");
    expect(await trust(u, await addPasskey(u))).toBe(true);
    expect(await state(u), "added, not yet used").toBe("passkey");
    expect(await gate(u, "/rpc/trust_sign_in_method"), "a password alone adds nothing more").toBe("PV040");
    expect(await gate(u, "/rpc/use_recovery_code")).toBe("passed");
    expect(await state(u, passkey)).toBe("ok");
    expect(await gate(u, "/items", passkey)).toBe("passed");
  });

  it("shows no date to somebody who has a method", async () => {
    const u = await member("admin");
    await trust(u, await addPasskey(u));
    expect(await status(u)).toEqual({ state: "ok", due_at: null });
  });

  it("gives recovery codes for a passkey, from a passkey sign-in only; one code lets them add a new one", async () => {
    const u = await overdue();
    const lost = await addPasskey(u);
    await trust(u, lost);
    const make = (c: Claims) => one(u, "select public.set_recovery_codes($1) v", [codes], c);
    expect(await errorCode(make(password))).toBe("42501");
    await make(passkey);
    expect(await one(u, "select public.recovery_codes_left() v", [], passkey)).toBe(10);
    expect(await one(u, "select public.use_recovery_code($1) v", [codes[2]], password)).toBe("ok");
    expect(await state(u)).toBe("setup");
    expect(await trust(u, await addPasskey(u))).toBe(true);
    expect(await state(u)).toBe("passkey");
    expect(await state(u, passkey)).toBe("ok");
    expect(await one(u, "select public.use_recovery_code($1) v", [codes[3]], password), "the set is spent").toBe("wrong");
  });

  it("refuses codes from a password sign-in even while nothing is required yet", async () => {
    const u = await member("viewer");
    await trust(u, await addPasskey(u));
    expect(await state(u)).toBe("ok");
    expect(await errorCode(one(u, "select public.set_recovery_codes($1) v", [codes], password))).toBe("42501");
  });

  it("lets an admin reset somebody who has only a passkey", async () => {
    const u = await overdue();
    await trust(u, await addPasskey(u));
    const id = (await db.admin.query("select id from public.tenant_members where user_id = $1", [u])).rows[0].id;
    const listed = await db.asUser(f.alice, async (q) => (await q("select * from public.members_two_factor($1)", [f.tenantA])).rows, { claims: code });
    expect(listed).toContainEqual({ member_id: id, can_reset: true });
    await db.asUser(f.alice, (q) => q("select * from public.reset_member_two_factor($1)", [id]), { claims: password, commit: true });
    expect(await state(u)).toBe("setup");
    await db.admin.query("update identity.two_factor_resets set expires_at = now() - interval '1 second' where user_id = $1", [u]);
    expect(await state(u), "the reset ran out").toBe("passkey");
  });
});
