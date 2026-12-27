import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, createTestDb, createUser, errorCode, twoTenantFixture, verifiedAddress, type TestDb } from "./helpers";

// Issue #831: a company address stays the company's. Two tenants (rule 1): A manages acme.test, B manages beta.test.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
let n = 0;

const memberId = async (t: string, u: string) => (await db.admin.query("select id from public.tenant_members where tenant_id = $1 and user_id = $2", [t, u])).rows[0].id as string;
const person = async (domain = "acme.test", role = "creator") => { const u = await createUser(db, `p${++n}@${domain}`); await addMember(db, f.alice, f.tenantA, u, role as "creator"); return u; };
/** What the sign-in service does: note the wanted address, then swap it when the link is opened. */
const ask = (u: string, to: string) => db.admin.query("update auth.users set email_change = $2 where id = $1", [u, to]);
const swap = (u: string, to: string) => db.admin.query("update auth.users set email = $2, email_change = '' where id = $1", [u, to]);
const allow = async (by: string, u: string, t = f.tenantA, claims: Record<string, unknown> = {}) => {
  const id = await memberId(t, u);
  return db.asUser(by, async (q) => (await q("select public.allow_address_change($1) v", [id])).rows[0].v as Date, { commit: true, claims });
};
const mine = (u: string) => db.asUser(u, async (q) => (await q("select * from public.my_managed_address()")).rows);
const resolve = (e: string) => db.asService(async (q) => (await q("select public.resolve_sign_in_email($1) e", [e])).rows[0].e as string | null);

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  await db.admin.query("update public.tenants set allowed_email_domains = array['acme.test'] where id = $1", [f.tenantA]);
  await db.admin.query("update public.tenants set allowed_email_domains = array['beta.test'] where id = $1", [f.tenantB]);
  await verifiedAddress(db, f.alice, "alice@acme.test");
  await verifiedAddress(db, f.bob, "bob@beta.test");
});
afterAll(async () => { await db.close(); });

describe("a managed sign-in address", () => {
  it("cannot be changed by the person, neither when asked for nor when the link is opened", async () => {
    const u = await person();
    expect(await errorCode(ask(u, "me@private.test"))).toBe("PV045");
    expect(await errorCode(swap(u, "me@private.test"))).toBe("PV045");
    expect(await mine(u)).toEqual([{ tenant_name: expect.any(String), domains: ["acme.test"], allowed_until: null }]);
    // everything else the sign-in service writes still works
    await db.admin.query("update auth.users set last_sign_in_at = now(), email = email, email_change = '' where id = $1", [u]);
  });

  it("can be changed once after an admin allows it; both steps are audited", async () => {
    const u = await person();
    const until = await allow(f.alice, u);
    expect(until.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    await ask(u, "new.name@acme.test");
    await swap(u, "new.name@acme.test");
    const { rows } = await db.admin.query("select tenant_id, field, old, new, actor_id from public.audit_log where entity_id = $1 and field in ('sign_in_address', 'address_change_allowed_until') order by id", [await memberId(f.tenantA, u)]);
    expect(rows.map((r) => r.field)).toEqual(["address_change_allowed_until", "sign_in_address"]);
    expect(rows[0].actor_id).toBe(f.alice);
    expect(rows[1]).toMatchObject({ tenant_id: f.tenantA, new: "new.name@acme.test", actor_id: u });
    expect(await errorCode(ask(u, "again@private.test"))).toBe("PV045");
  });

  it("an allowance runs out", async () => {
    const u = await person();
    await allow(f.alice, u);
    await db.admin.query("update identity.email_change_allowances set expires_at = now() - interval '1 minute' where user_id = $1", [u]);
    expect(await errorCode(ask(u, "me@private.test"))).toBe("PV045");
  });

  it("only an admin of that workspace, signed in lately and not an assistant, can allow it", async () => {
    const u = await person();
    expect(await errorCode(allow(f.bob, u)), "admin of another workspace").toBe("42501");
    expect(await errorCode(allow(u, u)), "the person").toBe("42501");
    expect(await errorCode(allow(f.alice, u, f.tenantA, { client_id: "some-assistant" })), "an assistant").toBe("42501");
    expect(await errorCode(allow(f.alice, u, f.tenantA, { amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 13 * 3600 }] })), "old sign-in").toBe("PV044");
    expect(await errorCode(ask(u, "me@private.test"))).toBe("PV045");
  });

  it("every workspace that manages the address has to allow it", async () => {
    const u = await person();
    await db.admin.query("update public.tenants set allowed_email_domains = array['beta.test', 'acme.test'] where id = $1", [f.tenantB]);
    await verifiedAddress(db, f.bob, "bob@acme.test");
    await addMember(db, f.bob, f.tenantB, u, "viewer");
    await allow(f.alice, u);
    expect(await errorCode(ask(u, "me@private.test"))).toBe("PV045");
    await allow(f.bob, u, f.tenantB);
    await ask(u, "me@private.test");
    await db.admin.query("update public.tenants set allowed_email_domains = array['beta.test'] where id = $1", [f.tenantB]);
  });

  it("leaves everybody else alone: admins, guests at another domain, people who left, domains that do not work", async () => {
    const guest = await person("freelance.test");
    expect(await mine(guest)).toEqual([]);
    expect(await errorCode(allow(f.alice, guest))).toBe("PV046");
    await swap(guest, "guest2@freelance.test");
    const admin = await person("acme.test", "admin");
    await swap(admin, "boss@private.test");
    const left = await person();
    await db.admin.query("update public.tenant_members set status = 'revoked' where user_id = $1", [left]);
    await swap(left, "left@private.test");
    const u = await person();
    await db.admin.query("delete from identity.emails where user_id = $1 and email = 'alice@acme.test'", [f.alice]);
    expect(await mine(u)).toEqual([]);
    await verifiedAddress(db, f.alice, "alice@acme.test");
    expect(await mine(u)).toHaveLength(1);
  });

  it("Members shows it to that workspace's admins only", async () => {
    const u = await person();
    const list = (by: string) => db.asUser(by, async (q) => (await q("select member_id from public.members_managed_address($1)", [f.tenantA])).rows.map((r) => r.member_id));
    expect(await list(f.alice)).toContain(await memberId(f.tenantA, u));
    expect(await list(f.bob)).toEqual([]);
    expect(await list(u)).toEqual([]);
    expect(await errorCode(db.asUser(u, (q) => q("select * from identity.email_change_allowances")))).toBe("42501");
    expect(await errorCode(db.asAnon((q) => q("select * from public.my_managed_address()")))).toBe("42501");
  });
});

describe("signing in with a linked address", () => {
  it("a private address does not open a managed account; one at the company's domain does", async () => {
    const u = await person();
    const { email } = (await db.admin.query("select email from auth.users where id = $1", [u])).rows[0];
    await verifiedAddress(db, u, "home@private.test");
    await verifiedAddress(db, u, "alias@acme.test");
    expect(await resolve("home@private.test")).toBeNull();
    expect(await resolve("alias@acme.test")).toBe(email);
    await db.admin.query("update public.tenant_members set status = 'revoked' where user_id = $1", [u]);
    expect(await resolve("home@private.test"), "no longer managed").toBe(email);
  });
});
