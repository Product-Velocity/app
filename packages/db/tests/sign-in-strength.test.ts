import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, twoTenantFixture, type TestDb } from "./helpers";

// Issue #810 slice 1: two-factor is enforced in front of the whole Data API, and a trusted passkey counts as a finished sign-in.
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;

const at = (offsetSeconds: number) => Math.floor(Date.now() / 1000) + offsetSeconds;
const password = { aal: "aal1", amr: [{ method: "password", timestamp: at(-600) }] };
const passkey = { aal: "aal1", amr: [{ method: "passkey", timestamp: at(-600) }] };
const code = { aal: "aal2", amr: [{ method: "totp", timestamp: at(-500) }, { method: "password", timestamp: at(-600) }] };
type Claims = Record<string, unknown>;

/** Runs the gate exactly as PostgREST does: with the caller's claims and the path of the request. */
const gate = (user: string, claims: Claims, path = "/items") =>
  db.asUser(user, async (q) => {
    await q("select set_config('request.path', $1, true)", [path]);
    await q("select public.check_request_session()");
    return "passed";
  }, { claims }).catch((e) => ((e as { code?: string }).code === "PGRST" ? JSON.parse((e as Error).message).code : Promise.reject(e)));
const needs = (user: string, claims: Claims) => db.asUser(user, async (q) => (await q("select public.session_needs_second_step() v")).rows[0].v, { claims });
const trust = (user: string, claims: Claims, kind: string, id: string) =>
  db.asUser(user, async (q) => (await q("select public.trust_sign_in_method($1, $2) v", [kind, id])).rows[0].v, { claims, commit: true });
const addPasskey = async (user: string) => (await db.admin.query("insert into auth.webauthn_credentials (user_id) values ($1) returning id", [user])).rows[0].id as string;
const addTotp = async (user: string, status = "verified") => (await db.admin.query("insert into auth.mfa_factors (user_id, status) values ($1, $2) returning id", [user, status])).rows[0].id as string;
const person = () => createUser(db, `${randomUUID()}@example.test`);

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
});
afterAll(async () => { await db.close(); });

describe("the gate in front of every request", () => {
  it("lets people without two-factor, visitors and the server through", async () => {
    expect(await gate(f.bob, password)).toBe("passed");
    await addTotp(f.bob, "unverified"); // an abandoned set-up is not two-factor
    expect(await gate(f.bob, password)).toBe("passed");
    await db.asAnon((q) => q("select public.check_request_session()"));
    await db.asService((q) => q("select public.check_request_session()"));
  });

  it("stops a password, email link or Google session of a person with two-factor until the code is entered", async () => {
    const u = await person();
    await trust(u, password, "totp", await addTotp(u));
    for (const method of ["password", "otp", "oauth"]) expect(await gate(u, { aal: "aal1", amr: [{ method, timestamp: at(-5) }] })).toBe("PV040");
    expect(await gate(u, { aal: "aal1" }), "no methods in the token").toBe("PV040");
    expect(await gate(u, { amr: "odd" }), "odd claims fail closed").toBe("PV040");
    expect(await gate(u, code)).toBe("passed");
    expect(await gate(f.alice, password), "nobody else is affected").toBe("passed");
  });

  it("still answers the few questions a half signed-in person needs", async () => {
    const u = await person();
    await addTotp(u);
    for (const p of ["session_needs_second_step", "invitation_preview", "invitation_account_exists", "mcp_authorize_all"]) expect(await gate(u, password, `/rpc/${p}`)).toBe("passed");
    for (const p of ["/rpc/accept_invitation", "/rpc/trust_sign_in_method", "/rpc/mcp_connect_many", "/rpc/create_tenant", "/tenants", ""]) expect(await gate(u, password, p)).toBe("PV040");
  });

  it("gives the pages the same answer", async () => {
    const u = await person();
    expect(await needs(u, password)).toBe(false);
    await addTotp(u);
    expect(await needs(u, password)).toBe(true);
    expect(await needs(u, code)).toBe(false);
  });
});

describe("a trusted passkey needs no code", () => {
  it("passes with a passkey added from a finished sign-in", async () => {
    const u = await person();
    await trust(u, password, "totp", await addTotp(u));
    const p = await addPasskey(u);
    expect(await gate(u, passkey), "not trusted yet").toBe("PV040");
    expect(await trust(u, code, "passkey", p)).toBe(true);
    expect(await gate(u, passkey)).toBe("passed");
    expect(await gate(u, password), "the password still needs the code").toBe("PV040");
  });

  it("a stolen password cannot add a passkey and skip the code", async () => {
    const u = await person();
    await trust(u, password, "totp", await addTotp(u));
    const p = await addPasskey(u);
    expect(await trust(u, password, "passkey", p)).toBe(false);
    // signing in with that very passkey does not vouch for it either
    expect(await trust(u, { aal: "aal1", amr: [{ method: "passkey", timestamp: at(60) }] }, "passkey", p)).toBe(false);
    expect(await gate(u, passkey)).toBe("PV040");
  });

  it("a stolen password cannot add an authenticator app to a person who has a passkey", async () => {
    const u = await person();
    expect(await trust(u, password, "passkey", await addPasskey(u)), "the first one is trusted").toBe(true);
    const t = await addTotp(u);
    expect(await trust(u, code, "totp", t), "the code comes from the new app itself").toBe(false);
    expect(await gate(u, code)).toBe("PV040");
    expect(await gate(u, passkey), "the owner keeps getting in").toBe("passed");
    expect(await trust(u, passkey, "totp", t), "and can confirm the app if it is theirs").toBe(true);
    expect(await gate(u, code)).toBe("passed");
  });

  it("an untrusted second passkey makes passkeys ask for the code until it is removed", async () => {
    const u = await person();
    await trust(u, password, "totp", await addTotp(u));
    await trust(u, code, "passkey", await addPasskey(u));
    const bad = await addPasskey(u);
    expect(await gate(u, passkey)).toBe("PV040");
    await db.admin.query("delete from auth.webauthn_credentials where id = $1", [bad]);
    expect(await gate(u, passkey)).toBe("passed");
  });

  it("nobody can trust or see another person's method", async () => {
    const [u, other] = [await person(), await person()];
    const p = await addPasskey(u);
    expect(await trust(other, password, "passkey", p)).toBe(false);
    await trust(u, password, "passkey", p);
    const mine = (who: string) => db.asUser(who, async (q) => (await q("select * from public.my_trusted_methods()")).rows);
    expect(await mine(u)).toEqual([{ kind: "passkey", method_id: p }]);
    expect(await mine(other)).toEqual([]);
    await expect(db.asUser(u, (q) => q("select 1 from identity.trusted_methods"))).rejects.toThrow(/permission denied/);
  });
});

describe("AI assistants", () => {
  it("a live connection keeps working; an unknown client does not get around the code", async () => {
    await addTotp(f.alice);
    const token = { ...password, client_id: "client-1" };
    expect(await gate(f.alice, token)).toBe("PV040");
    await db.admin.query("update public.tenants set claude_enabled = true where id = $1", [f.tenantA]);
    await db.asUser(f.alice, (q) => q("select public.mcp_connect($1, 'client-1', 'Claude')", [f.tenantA]), { commit: true, claims: code });
    expect(await gate(f.alice, token)).toBe("passed");
    expect(await gate(f.alice, { ...password, client_id: "client-2" })).toBe("PV040");
    await db.admin.query("update public.mcp_connections set revoked_at = now() where client_id = 'client-1'");
    expect(await gate(f.alice, token)).toBe("PV040");
    await expect(db.asUser(f.alice, (q) => q("select public.trust_sign_in_method('totp', $1)", [randomUUID()]), { claims: token })).rejects.toThrow(/assistant/);
  });
});
