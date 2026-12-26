import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, createUser, errorCode, twoTenantFixture, type TestDb } from "./helpers";

// Issue #810: who may be told "you already have an account" after a sign-up with their address, and how often.
let db: TestDb;
let alice: string;
const claim = (email: string | null) => db.asService(async (q) => (await q("select public.claim_existing_account_notice($1) v", [email])).rows[0].v as boolean, { commit: true });

beforeAll(async () => { db = await createTestDb(); alice = (await twoTenantFixture(db)).alice; });
afterAll(async () => { await db.close(); });

describe("the turn to email somebody that they already have an account", () => {
  it("is given for a confirmed account, however the address is typed, and once in 12 hours", async () => {
    const u = await createUser(db, "ned@acme.test");
    expect(await claim("  Ned@Acme.test ")).toBe(true);
    expect(await claim("ned@acme.test")).toBe(false);
    await db.admin.query("update identity.existing_account_notices set sent_at = now() - interval '11 hours' where user_id = $1", [u]);
    expect(await claim("ned@acme.test")).toBe(false);
    await db.admin.query("update identity.existing_account_notices set sent_at = now() - interval '13 hours' where user_id = $1", [u]);
    expect(await claim("ned@acme.test")).toBe(true);
    expect(await claim("ned@acme.test")).toBe(false);
  });

  it("is given once when two requests come at the same time", async () => {
    await createUser(db, "twice@acme.test");
    expect((await Promise.all([claim("twice@acme.test"), claim("twice@acme.test")])).sort()).toEqual([false, true]);
  });

  it("is not given for an unknown address, no address, or an account that is not confirmed (that one gets the confirmation email)", async () => {
    const u = await createUser(db, "new@acme.test");
    await db.admin.query("update auth.users set email_confirmed_at = null where id = $1", [u]);
    for (const e of ["nobody@acme.test", "new@acme.test", "", null]) expect(await claim(e), String(e)).toBe(false);
  });

  it("is for the server only: nobody can ask whether an address has an account, or read the list", async () => {
    const ask = "select public.claim_existing_account_notice('bob@example.test')";
    const read = "select * from identity.existing_account_notices";
    for (const sql of [ask, read]) {
      expect(await errorCode(db.asUser(alice, (q) => q(sql))), sql).toBe("42501");
      expect(await errorCode(db.asAnon((q) => q(sql))), sql).toBe("42501");
    }
  });
});
