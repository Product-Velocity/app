import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addMember, createTestDb, createUser, errorCode, hashToken, twoTenantFixture, type TestDb } from "./helpers";

// Issue #810 slice 3: back in after losing the authenticator app, with a recovery code or a reset by an admin or by staff.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let staff: string;

const now = () => Math.floor(Date.now() / 1000);
const password = { aal: "aal1", amr: [{ method: "password", timestamp: now() - 60 }] };
const code = { aal: "aal2", amr: [{ method: "totp", timestamp: now() - 30 }, { method: "password", timestamp: now() - 60 }] };
const assistant = { ...code, client_id: "some-assistant" };
type Claims = Record<string, unknown>;
const set = (n = 0) => Array.from({ length: 10 }, (_, i) => `code-${n}-${i}`);
const one = <T>(user: string, sql: string, params: unknown[], claims: Claims = code, commit = true) =>
  db.asUser(user, async (q) => (await q(sql, params)).rows[0]?.v as T, { claims, commit });

const make = (u: string, codes = set(), claims: Claims = code) => one(u, "select public.set_recovery_codes($1) v", [codes.map(hashToken)], claims);
const use = (u: string, c: string, claims: Claims = password) => one<string>(u, "select public.use_recovery_code($1) v", [hashToken(c)], claims);
const left = (u: string, claims: Claims = code) => one<number>(u, "select public.recovery_codes_left() v", [], claims);
const needs = (u: string) => one<boolean>(u, "select public.session_needs_second_step() v", [], password);
const trust = (u: string, id: string, claims: Claims = password) => one<boolean>(u, "select public.trust_sign_in_method('totp', $1) v", [id], claims);
const addTotp = async (u: string) => (await db.admin.query("insert into auth.mfa_factors (user_id, status, created_at) values ($1, 'verified', clock_timestamp()) returning id", [u])).rows[0].id as string;
const count = async (sql: string, u: string) => Number((await db.admin.query(sql, [u])).rows[0].count);
const memberId = async (t: string, u: string) => (await db.admin.query("select id from public.tenant_members where tenant_id = $1 and user_id = $2", [t, u])).rows[0].id as string;
const withApp = async () => { const u = await createUser(db, `${randomUUID()}@example.test`); await trust(u, await addTotp(u)); return u; };
const inA = async () => { const u = await withApp(); await addMember(db, f.alice, f.tenantA, u, "creator"); return u; };
const reset = async (by: string, u: string, t = f.tenantA, claims: Claims = password) => {
  const id = await memberId(t, u);
  return db.asUser(by, async (q) => (await q("select * from public.reset_member_two_factor($1)", [id])).rows[0], { claims, commit: true });
};
const staffReset = async (u: string, t = f.tenantA, by = staff) => {
  const id = await memberId(t, u);
  return db.asUser(by, async (q) => (await q("select * from public.platform_reset_two_factor($1)", [id])).rows[0], { claims: password, commit: true });
};

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  staff = await createUser(db, "staff@example.test");
  await db.admin.query("insert into platform.admins (user_id) values ($1)", [staff]);
});
beforeEach(() => db.admin.query("update auth.users set last_sign_in_at = now() where id = $1", [staff]));
afterAll(async () => { await db.close(); });

describe("recovery codes", () => {
  it("lets a person back in with one code, takes the lost app off, and spends the whole set", async () => {
    const u = await withApp();
    await make(u);
    expect(await left(u)).toBe(10);
    expect(await needs(u)).toBe(true);
    expect(await use(u, "code-0-3")).toBe("ok");
    expect(await needs(u)).toBe(false);
    expect(await count("select count(*) from auth.mfa_factors where user_id = $1", u)).toBe(0);
    await trust(u, await addTotp(u));
    expect(await left(u)).toBe(0);
    expect(await use(u, "code-0-4"), "a code of the lost app").toBe("wrong");
  });

  it("keeps only hashes, and a new set stops the old one", async () => {
    const u = await withApp();
    await make(u, set(1));
    await make(u, set(2));
    const { rows } = await db.admin.query("select code_hash from identity.recovery_codes where user_id = $1", [u]);
    expect(rows).toHaveLength(10);
    expect(JSON.stringify(rows)).not.toContain("code-");
    expect(await use(u, "code-1-0")).toBe("wrong");
    expect(await use(u, "code-2-0")).toBe("ok");
  });

  it("locks after ten wrong tries, for that person only, and opens again", async () => {
    const [u, other] = [await withApp(), await withApp()];
    await make(u); await make(other);
    for (let i = 0; i < 10; i++) expect(await use(u, `no-${i}`)).toBe("wrong");
    expect(await use(u, "code-0-0")).toBe("locked");
    expect(await use(other, "code-0-0")).toBe("ok");
    await db.admin.query("update identity.recovery_attempts set locked_until = now() - interval '1 second' where user_id = $1", [u]);
    expect(await use(u, "code-0-0")).toBe("ok");
  });

  it("never accepts another person's code", async () => {
    const [u, other] = [await withApp(), await withApp()];
    await make(u, set(5)); await make(other, set(6));
    expect(await use(other, "code-5-0")).toBe("wrong");
  });

  it("makes codes only from a finished sign-in, never for an assistant, and only with two-factor on", async () => {
    const u = await withApp();
    expect(await errorCode(make(u, set(), password))).toBe("42501");
    expect(await errorCode(make(u, set(), assistant))).toBe("42501");
    await make(u);
    expect(await errorCode(use(u, "code-0-0", { ...password, client_id: "some-assistant" }))).toBe("42501");
    const plain = await createUser(db, `${randomUUID()}@example.test`);
    expect(await errorCode(make(plain, set(), password))).toBe("PV041");
    expect(await errorCode(make(u, set().slice(0, 9)))).toBe("22023");
    expect(await errorCode(make(u, Array(10).fill("same")))).toBe("22023");
  });

  it("is reachable past the gate, and making codes is not", async () => {
    const u = await withApp();
    const gate = (path: string) => db.asUser(u, async (q) => { await q("select set_config('request.path', $1, true)", [path]); await q("select public.check_request_session()"); return "passed"; }, { claims: password }).catch((e) => (e as { code: string }).code);
    expect(await gate("/rpc/use_recovery_code")).toBe("passed");
    for (const p of ["/rpc/set_recovery_codes", "/rpc/recovery_codes_left", "/rpc/reset_member_two_factor", "/items"]) expect(await gate(p)).toBe("PGRST");
  });

  it("lets somebody with a passkey add a new app after a reset, and only then", async () => {
    const u = await withApp();
    await db.admin.query("insert into auth.webauthn_credentials (user_id) values ($1)", [u]);
    await make(u);
    await use(u, "code-0-0");
    const app = await addTotp(u);
    expect(await trust(u, app)).toBe(true);
    await db.admin.query("delete from auth.mfa_factors where user_id = $1", [u]);
    expect(await trust(u, await addTotp(u)), "the permission is used up").toBe(false);
  });
});

describe("reset by a workspace admin", () => {
  it("takes two-factor off, signs the person out, writes the audit log and says who to tell", async () => {
    const u = await inA();
    await make(u);
    await db.admin.query("insert into auth.sessions (user_id) values ($1)", [u]);
    const told = await reset(f.alice, u);
    expect(told.email).toContain("@example.test");
    expect(told.workspace).toBe("Tenant A");
    expect(await needs(u)).toBe(false);
    expect(await count("select count(*) from auth.sessions where user_id = $1", u)).toBe(0);
    expect(await count("select count(*) from identity.recovery_codes where user_id = $1", u)).toBe(0);
    const { rows } = await db.admin.query("select actor_id, via, new from public.audit_log where tenant_id = $1 and field = 'two_factor' and entity_id = $2", [f.tenantA, await memberId(f.tenantA, u)]);
    expect(rows).toEqual([{ actor_id: f.alice, via: "UI", new: "reset" }]);
  });

  it("refuses somebody who is also in another workspace, or is Product Velocity staff", async () => {
    const u = await inA();
    await addMember(db, f.bob, f.tenantB, u, "viewer");
    expect(await errorCode(reset(f.alice, u))).toBe("PV043");
    await db.admin.query("update public.tenant_members set status = 'paused' where tenant_id = $1 and user_id = $2", [f.tenantB, u]);
    expect(await errorCode(reset(f.alice, u)), "paused there still counts").toBe("PV043");
    const s = await inA();
    await db.admin.query("insert into platform.admins (user_id) values ($1)", [s]);
    expect(await errorCode(reset(f.alice, s))).toBe("PV043");
    expect(await needs(u)).toBe(true);
  });

  it("refuses other workspaces' admins, non-admins, assistants, oneself and staff without a membership", async () => {
    const u = await inA();
    expect(await errorCode(reset(f.bob, u))).toBe("42501");
    expect(await errorCode(reset(f.carol, u))).toBe("42501");
    expect(await errorCode(reset(staff, u))).toBe("42501");
    expect(await errorCode(reset(f.alice, u, f.tenantA, { ...password, client_id: "x" }))).toBe("42501");
    expect(await errorCode(reset(f.alice, f.alice))).toBe("PV042");
    expect(await errorCode(reset(f.alice, f.carol)), "two-factor is off").toBe("PV041");
    expect(await needs(u)).toBe(true);
  });

  it("shows admins of the workspace, and nobody else, who has it on", async () => {
    const [u, both] = [await inA(), await inA()];
    await addMember(db, f.bob, f.tenantB, both, "viewer");
    const list = (by: string, t: string) => db.asUser(by, async (q) => (await q("select * from public.members_two_factor($1)", [t])).rows, { claims: password });
    const rows = await list(f.alice, f.tenantA);
    expect(rows).toContainEqual({ member_id: await memberId(f.tenantA, u), can_reset: true });
    expect(rows).toContainEqual({ member_id: await memberId(f.tenantA, both), can_reset: false });
    expect(rows.map((r) => r.member_id)).not.toContain(await memberId(f.tenantA, f.carol));
    expect(await errorCode(list(f.bob, f.tenantA))).toBe("42501");
    expect(await errorCode(list(f.carol, f.tenantA))).toBe("42501");
  });
});

describe("reset by Product Velocity staff", () => {
  it("works for somebody in several workspaces and is kept out of the workspace's own log", async () => {
    const u = await inA();
    await addMember(db, f.bob, f.tenantB, u, "viewer");
    await staffReset(u);
    expect(await needs(u)).toBe(false);
    const sql = (t: string) => `select count(*) from ${t} where field = 'member_two_factor_reset' and new ->> 'member' = $1`;
    const m = await memberId(f.tenantA, u);
    expect(await count(sql("public.audit_log"), m)).toBe(0);
    expect(await count(sql("platform.staff_audit_log"), m)).toBe(1);
  });

  it("needs a staff member who signed in recently", async () => {
    const u = await inA();
    expect(await errorCode(staffReset(u, f.tenantA, f.alice))).toBe("42501");
    await db.admin.query("update auth.users set last_sign_in_at = now() - interval '2 hours' where id = $1", [staff]);
    expect(await errorCode(staffReset(u))).toBe("PV020");
    expect(await needs(u)).toBe(true);
  });
});

it("keeps the tables and inner functions away from everybody who calls the API", async () => {
  for (const t of ["recovery_codes", "recovery_attempts", "two_factor_resets", "sign_in_changes"]) {
    expect(await errorCode(db.asUser(f.alice, (q) => q(`select * from identity.${t}`)))).toBe("42501");
    expect((await db.admin.query("select relrowsecurity v from pg_class where oid = $1::regclass", [`identity.${t}`])).rows[0].v).toBe(true);
  }
  expect(await errorCode(db.asUser(f.alice, (q) => q("select identity.clear_two_factor($1, interval '1 day')", [f.bob])))).toBe("42501");
  for (const fn of ["use_recovery_code('x')", "recovery_codes_left()", `reset_member_two_factor('${randomUUID()}')`]) expect(await errorCode(db.asAnon((q) => q(`select public.${fn}`)))).toBe("42501");
});
