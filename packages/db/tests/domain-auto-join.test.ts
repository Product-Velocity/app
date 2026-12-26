import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, verifiedAddress, type TestDb } from "./helpers";

// Issue #673: a confirmed email at an authorized domain joins as an active Viewer (per-workspace switch, default on). Two tenants (rule 1).
let db: TestDb;
let f: Awaited<ReturnType<typeof twoTenantFixture>>;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const rpc = <T,>(user: string, sql: string, params: unknown[] = []) => db.asUser(user, async (q) => (await q(sql, params)).rows as T[], { commit: true });
const join = (user: string) => rpc<{ tenant_id: string; created: boolean; joined: boolean }>(user, "select * from public.request_access_by_domain()");
const member = async (tenant: string, user: string) =>
  (await db.admin.query("select status, role, is_approver, requested_via_email from public.tenant_members where tenant_id = $1 and user_id = $2", [tenant, user])).rows[0];

beforeAll(async () => {
  db = await createTestDb();
  f = await twoTenantFixture(db);
  await db.admin.query("update public.tenants set allowed_email_domains = array['acme.test'] where id = $1", [f.tenantA]);
  await verifiedAddress(db, f.alice, "alice@acme.test");
  await verifiedAddress(db, f.bob, "bob@beta.test");
  await db.admin.query("update public.tenants set allowed_email_domains = array['beta.test'], auto_join_authorized_domains = false where id = $1", [f.tenantB]);
});
afterAll(async () => { await db.close(); });

describe("domain auto-join", () => {
  it("is on by default, and a confirmed address joins as an active Viewer with access to its own workspace only", async () => {
    expect((await db.admin.query("select auto_join_authorized_domains a from public.tenants where id = $1", [f.tenantA])).rows[0].a).toBe(true);
    const id = await createUser(db, "new@acme.test");
    const rows = await join(id);
    expect(rows).toEqual([{ tenant_id: f.tenantA, tenant_name: expect.any(String), created: true, joined: true }]);
    expect(await member(f.tenantA, id)).toEqual({ status: "active", role: "viewer", is_approver: false, requested_via_email: null });
    expect(await db.asUser(id, async (q) => (await q("select id from public.tenants")).rows.map((r) => r.id))).toEqual([f.tenantA]);
    expect(await errorCode(db.asUser(id, (q) => q("insert into public.projects (tenant_id, name) values ($1, 'X')", [f.tenantA])))).toBe("42501");
    expect(await member(f.tenantB, id)).toBeUndefined();
    const audit = await db.admin.query("select via from public.audit_log where entity = 'tenant_members' and field = 'status' and new = '\"active\"' and actor_id = $1", [id]);
    expect(audit.rows[0]?.via).toBe("system");
  });

  it("a second call does not join or notify again", async () => {
    const id = await createUser(db, "twice@acme.test");
    await join(id);
    expect(await join(id)).toEqual([]);
  });

  it("an unconfirmed address gets nothing", async () => {
    const id = await createUser(db, "unconfirmed@acme.test", { confirmed: false });
    expect(await join(id)).toEqual([]);
    expect(await member(f.tenantA, id)).toBeUndefined();
  });

  it("a workspace with the switch off still creates Requested Access, which grants nothing", async () => {
    const id = await createUser(db, "waiting@beta.test");
    expect(await join(id)).toEqual([{ tenant_id: f.tenantB, tenant_name: expect.any(String), created: true, joined: false }]);
    expect((await member(f.tenantB, id)).status).toBe("requested");
    expect(await db.asUser(id, async (q) => Number((await q("select count(*) n from public.tenants")).rows[0].n))).toBe(0);
  });

  it("paused and revoked people are not let back in by signing up again", async () => {
    for (const status of ["paused", "revoked"]) {
      const id = await createUser(db, `${status}@acme.test`);
      await join(id);
      await db.admin.query("update public.tenant_members set status = $3 where tenant_id = $1 and user_id = $2", [f.tenantA, id, status]);
      expect(await join(id)).toEqual([]);
      expect((await member(f.tenantA, id)).status).toBe(status);
    }
  });

  it("verifying a linked address at the domain joins as Viewer and remembers the address; removing it sends the person back to review", async () => {
    const id = await createUser(db, "home@elsewhere.test");
    await rpc(id, "select * from public.link_email_start($1, $2)", ["work@acme.test", sha("123456")]);
    const out = await rpc<{ ok: boolean; tenant_id: string; created: boolean; joined: boolean }>(id, "select * from public.link_email_verify($1, $2)", ["work@acme.test", "123456"]);
    expect(out).toEqual([{ ok: true, tenant_id: f.tenantA, tenant_name: expect.any(String), created: true, joined: true }]);
    expect(await member(f.tenantA, id)).toMatchObject({ status: "active", role: "viewer", requested_via_email: "work@acme.test" });
    await rpc(id, "select public.remove_linked_email($1)", ["work@acme.test"]);
    expect((await member(f.tenantA, id)).status).toBe("requested");
  });

  it("only an admin of the workspace can switch it", async () => {
    await db.asUser(f.carol, (q) => q("update public.tenants set auto_join_authorized_domains = false where id = $1", [f.tenantA]), { commit: true }).catch(() => undefined);
    await db.asUser(f.bob, (q) => q("update public.tenants set auto_join_authorized_domains = false where id = $1", [f.tenantA]), { commit: true }).catch(() => undefined);
    expect((await db.admin.query("select auto_join_authorized_domains a from public.tenants where id = $1", [f.tenantA])).rows[0].a).toBe(true);
    await db.asUser(f.alice, (q) => q("update public.tenants set auto_join_authorized_domains = false where id = $1", [f.tenantA]), { commit: true });
    const id = await createUser(db, "late@acme.test");
    expect((await join(id))[0]).toMatchObject({ created: true, joined: false });
    await db.admin.query("update public.tenants set auto_join_authorized_domains = true where id = $1", [f.tenantA]);
  });
});

describe("a pending invitation wins over auto-join (issue #689)", () => {
  const invite = (email: string, role: string, approver: boolean, token: string) =>
    db.asUser(f.alice, (q) => q("insert into public.invitations (tenant_id, email, role, is_approver, token_hash) values ($1, $2, $3, $4, $5)", [f.tenantA, email, role, approver, sha(token)]), { commit: true });

  it("does not make an invited person a Viewer, so accepting gives the invited role", async () => {
    const id = await createUser(db, "invited@acme.test");
    await invite("invited@acme.test", "admin", true, "tok-invited-689");
    expect(await join(id)).toEqual([]);
    expect(await member(f.tenantA, id)).toBeUndefined();
    await db.asUser(id, (q) => q("select public.accept_invitation('tok-invited-689')"), { commit: true });
    expect(await member(f.tenantA, id)).toEqual({ status: "active", role: "admin", is_approver: true, requested_via_email: null });
  });

  it("auto-join applies again once the invitation is revoked or used", async () => {
    const id = await createUser(db, "revoked@acme.test");
    await invite("revoked@acme.test", "admin", true, "tok-revoked-689");
    await db.admin.query("update public.invitations set revoked_at = now() where token_hash = $1", [sha("tok-revoked-689")]);
    expect((await join(id))[0]).toMatchObject({ tenant_id: f.tenantA, joined: true });
  });

  it("an invitation to one workspace does not stop auto-join into another", async () => {
    const id = await createUser(db, "other@acme.test");
    await db.admin.query("update public.tenants set allowed_email_domains = array['acme.test'] where id = $1", [f.tenantB]);
    await verifiedAddress(db, f.bob, "bob@acme.test");
    await db.asUser(f.bob, (q) => q("insert into public.invitations (tenant_id, email, role, is_approver, token_hash) values ($1, 'other@acme.test', 'admin', false, $2)", [f.tenantB, sha("tok-other-689")]), { commit: true });
    expect(await join(id)).toEqual([{ tenant_id: f.tenantA, tenant_name: expect.any(String), created: true, joined: true }]);
    expect(await member(f.tenantB, id)).toBeUndefined();
    await db.admin.query("update public.tenants set allowed_email_domains = array['beta.test'] where id = $1", [f.tenantB]);
  });
});

describe("who a listed domain lets in (issue #810)", () => {
  type Offer = { tenant_id: string; tenant_name: string; joins_at_once: boolean; needs_code: boolean };
  const offers = (user: string, claims?: Record<string, unknown>) =>
    db.asUser(user, async (q) => (await q("select * from public.company_workspaces()")).rows as Offer[], { claims });
  const list = (tenant: string, domains: string[]) => db.admin.query("update public.tenants set allowed_email_domains = $2 where id = $1", [tenant, domains]);
  const works = async (user: string, tenant: string) =>
    db.asUser(user, async (q) => (await q("select * from public.workspace_domain_states($1)", [tenant])).rows);

  it("a domain no active admin has an address at lets nobody in, and the settings say so", async () => {
    await list(f.tenantB, ["beta.test", "victim.test"]);
    const id = await createUser(db, "staff@victim.test");
    expect(await offers(id)).toEqual([]);
    expect(await join(id)).toEqual([]);
    expect(await works(f.bob, f.tenantB)).toEqual([{ domain: "beta.test", works: true }, { domain: "victim.test", works: false }]);
    await rpc(id, "select * from public.link_email_start($1, $2)", ["second@victim.test", sha("123456")]);
    expect((await rpc<{ ok: boolean; tenant_id: string | null }>(id, "select * from public.link_email_verify($1, $2)", ["second@victim.test", "123456"]))[0]).toMatchObject({ ok: true, tenant_id: null });
    expect(await member(f.tenantB, id)).toBeUndefined();
    await list(f.tenantB, ["beta.test"]);
  });

  it("a viewer's address, an unconfirmed admin address or a paused admin does not make a domain work", async () => {
    await list(f.tenantB, ["gamma.test"]);
    const id = await createUser(db, "new@gamma.test");
    const viewer = await createUser(db, "viewer@gamma.test");
    await db.admin.query("insert into public.tenant_members (tenant_id, user_id, role, status) values ($1, $2, 'viewer', 'active')", [f.tenantB, viewer]);
    expect(await join(id)).toEqual([]);
    const admin = await createUser(db, "admin@gamma.test", { confirmed: false });
    await db.admin.query("insert into public.tenant_members (tenant_id, user_id, role, status) values ($1, $2, 'admin', 'active')", [f.tenantB, admin]);
    expect(await join(id)).toEqual([]);
    await db.admin.query("update auth.users set email_confirmed_at = now() where id = $1", [admin]);
    await db.admin.query("update public.tenant_members set status = 'paused' where tenant_id = $1 and user_id = $2", [f.tenantB, admin]);
    expect(await join(id)).toEqual([]);
    await db.admin.query("update public.tenant_members set status = 'active' where tenant_id = $1 and user_id = $2", [f.tenantB, admin]);
    expect((await join(id))[0]).toMatchObject({ tenant_id: f.tenantB, joined: false });
    await list(f.tenantB, ["beta.test"]);
  });

  it("somebody who signed up with Google or GitHub confirms the address through our email first", async () => {
    for (const provider of ["google", "github"] as const) {
      const id = await createUser(db, `${provider}@acme.test`, { provider });
      expect(await join(id)).toEqual([]);
      expect(await offers(id)).toEqual([{ tenant_id: f.tenantA, tenant_name: expect.any(String), joins_at_once: true, needs_code: true }]);
      const oauth = { amr: [{ method: "oauth", timestamp: 1 }] };
      expect((await offers(id, oauth))[0]!.needs_code).toBe(true);
      const claims = { amr: [{ method: "otp", timestamp: 1 }] };
      expect((await offers(id, claims))[0]!.needs_code).toBe(false);
      const rows = await db.asUser(id, async (q) => (await q("select * from public.request_access_by_domain()")).rows, { commit: true, claims });
      expect(rows[0]).toMatchObject({ tenant_id: f.tenantA, joined: true });
      expect(await offers(id, claims)).toEqual([]);
    }
  });

  it("offers nothing to an unconfirmed address, a stranger, an invited, waiting or revoked person, or for a paused account", async () => {
    expect(await offers(await createUser(db, "u@acme.test", { confirmed: false }))).toEqual([]);
    expect(await offers(await createUser(db, "u@elsewhere.test"))).toEqual([]);
    const waiting = await createUser(db, "w@beta.test");
    await join(waiting);
    expect(await offers(waiting)).toEqual([]);
    await db.admin.query("update public.tenant_members set status = 'revoked' where user_id = $1", [waiting]);
    expect(await offers(waiting)).toEqual([]);
    const invited = await createUser(db, "i@acme.test");
    await db.asUser(f.alice, (q) => q("insert into public.invitations (tenant_id, email, role, is_approver, token_hash) values ($1, 'i@acme.test', 'creator', false, $2)", [f.tenantA, sha("tok-810")]), { commit: true });
    expect(await offers(invited)).toEqual([]);
    const late = await createUser(db, "p@acme.test");
    await db.admin.query("update public.tenants set suspended_at = now() where id = $1", [f.tenantA]);
    expect(await offers(late)).toEqual([]);
    expect(await join(late)).toEqual([]);
    await db.admin.query("update public.tenants set suspended_at = null where id = $1", [f.tenantA]);
    expect(await offers(late)).toHaveLength(1);
  });

  it("only an admin of the workspace sees which domains work", async () => {
    expect(await works(f.alice, f.tenantA)).toEqual([{ domain: "acme.test", works: true }]);
    expect(await works(f.carol, f.tenantA)).toEqual([]);
    expect(await works(f.bob, f.tenantA)).toEqual([]);
  });
});
