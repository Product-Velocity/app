import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { addMember, createTestDb, createUser, errorCode, hashToken, twoTenantFixture, type TestDb } from "./helpers";

// Issue #810 slice 6: idle browsers are signed out, and sensitive changes need a sign-in of the last 12 hours.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
const HOUR = 3600;
const signedIn = (hoursAgo: number, method = "password") => ({ amr: [{ method, timestamp: Math.floor(Date.now() / 1000) - hoursAgo * HOUR }] });
const [fresh, stale] = [signedIn(11), signedIn(13)];
const run = (u: string, sql: string, params: unknown[], claims: Record<string, unknown>) => errorCode(db.asUser(u, (q) => q(sql, params), { claims }));
const person = () => createUser(db, `${randomUUID()}@example.test`);

beforeAll(async () => { db = await createTestDb(); f = await twoTenantFixture(db); });
afterAll(async () => { await db.close(); });

describe("a recent sign-in", () => {
  let member: string;
  beforeAll(async () => { member = await person(); await addMember(db, f.alice, f.tenantA, member, "creator" as never); });
  const both = async (sql: string, params: () => unknown[]) => [await run(f.alice, sql, params(), stale), await run(f.alice, sql, params(), fresh)];

  it("is needed to change a role or make an approver", async () => {
    expect(await both("update public.tenant_members set role = 'admin' where user_id = $1", () => [member])).toEqual(["PV044", null]);
    expect(await both("update public.tenant_members set is_approver = true where user_id = $1", () => [member])).toEqual(["PV044", null]);
    expect(await run(f.alice, "update public.tenant_members set role = role where user_id = $1", [member], stale), "nothing changed").toBe(null);
  });

  it("is needed to invite an admin or approver, not a viewer", async () => {
    const sql = "insert into public.invitations (tenant_id, email, role, is_approver, token_hash) values ($1, $2, $3, $4, $5)";
    const invite = (role: string, approver: boolean) => () => [f.tenantA, `${randomUUID()}@example.test`, role, approver, hashToken(randomUUID())];
    expect(await both(sql, invite("admin", false))).toEqual(["PV044", null]);
    expect(await both(sql, invite("creator", true))).toEqual(["PV044", null]);
    expect(await both(sql, invite("viewer", false))).toEqual([null, null]);
  });

  it("is needed to disconnect GitHub and to connect it again", async () => {
    const end = "select public.github_disconnect($1)"; // the workspace of the fixture is connected
    expect(await both(end, () => [f.tenantA])).toEqual(["PV044", null]);
    await db.asUser(f.alice, (q) => q(end, [f.tenantA]), { commit: true });
    expect(await both("insert into public.github_connections (tenant_id, expected_account) values ($1, 'acme')", () => [f.tenantA])).toEqual(["PV044", null]);
  });

  it("is needed to change the workspace's sign-in rules, not its name", async () => {
    expect(await both("update public.tenants set trust_provider_sign_in = true where id = $1", () => [f.tenantA])).toEqual(["PV044", null]);
    expect(await both("update public.tenants set require_strong_sign_in = true where id = $1", () => [f.tenantA])).toEqual(["PV044", null]);
    expect(await run(f.alice, "update public.tenants set name = 'New', trust_provider_sign_in = trust_provider_sign_in where id = $1", [f.tenantA], stale)).toBe(null);
  });

  it("is the newest of what the session did: a code entered now counts, a token that does not say does not", async () => {
    const lately = async (claims: Record<string, unknown>) => (await db.asUser(f.alice, (q) => q("select public.signed_in_lately() v"), { claims })).rows[0].v;
    expect(await lately({ amr: [...stale.amr, ...signedIn(0, "totp").amr] })).toBe(true);
    expect(await lately(stale)).toBe(false);
    expect(await lately({ amr: undefined })).toBe(false);
    expect(await lately({ amr: ["password"] })).toBe(false);
  });

  it("is not needed to accept an invitation after having been removed", async () => {
    const [token, email] = [randomUUID(), `${randomUUID()}@example.test`];
    const back = await createUser(db, email);
    await addMember(db, f.alice, f.tenantA, back, "viewer" as never);
    await db.admin.query("update public.tenant_members set status = 'revoked' where user_id = $1", [back]);
    await db.asUser(f.alice, (q) => q("insert into public.invitations (tenant_id, email, role, token_hash) values ($1, $2, 'admin', $3)", [f.tenantA, email, hashToken(token)]), { commit: true });
    expect(await run(back, "select public.accept_invitation($1)", [token], stale)).toBe(null);
  });
});

describe("idle browsers", () => {
  it("ends after 30 days without use, 7 for staff, and never an assistant's connection", async () => {
    const [u, staff] = [await person(), await person()];
    await db.admin.query("insert into platform.admins (user_id) values ($1)", [staff]);
    const add = async (user: string, created: number, refreshed: number | null, client: string | null = null) =>
      (await db.admin.query("insert into auth.sessions (user_id, created_at, refreshed_at, oauth_client_id) values ($1, now() - make_interval(days => $2), (now() - make_interval(days => $3)) at time zone 'utc', $4) returning id", [user, created, refreshed, client])).rows[0].id as string;
    const keep = [await add(u, 200, 29), await add(u, 29, null), await add(u, 200, 100, randomUUID()), await add(staff, 90, 6)];
    const end = [await add(u, 200, 31), await add(u, 31, null), await add(staff, 90, 8)];
    expect((await db.admin.query("select identity.end_idle_sessions() n")).rows[0].n).toBe(end.length);
    const left = (await db.admin.query("select id from auth.sessions where user_id = any($1)", [[u, staff]])).rows.map((r) => r.id as string);
    expect(left.sort()).toEqual(keep.sort());
  });

  it("cannot be run from a browser", async () => {
    expect(await run(f.alice, "select identity.end_idle_sessions()", [], fresh)).toBe("42501");
  });
});
