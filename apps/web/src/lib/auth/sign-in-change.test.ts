import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: { key: string; msg: { to: string; subject: string; text: string; html: string } }[] = [];
let ok = true;
vi.mock("@/lib/email/send", () => ({ sendLogged: async (key: string, msg: never) => { sent.push({ key, msg }); return ok ? { ok: true, id: "1" } : { ok: false, error: "no" }; } }));
vi.mock("@/lib/email/override", () => ({ loadEmailOverride: async () => null }));
let site = "https://app.example";
vi.mock("@/lib/site-url", () => ({ siteUrl: async () => site }));

import { SIGN_IN_CHANGES, tellMe, tellSignInChange, type SignInChange } from "./sign-in-change";

beforeEach(() => { sent.length = 0; ok = true; site = "https://app.example"; });

describe("the email about a sign-in change", () => {
  it("goes to the person, says what happened and links to Security, for every change", async () => {
    for (const c of Object.keys(SIGN_IN_CHANGES) as SignInChange[]) {
      expect(await tellSignInChange({ email: "ada@acme.test", name: "Ada Vos" }, c), c).toBe(true);
      const m = sent.at(-1)!;
      expect(m.key).toBe("app.sign-in-change");
      expect(m.msg.to).toBe("ada@acme.test");
      expect(m.msg.text).toContain("Hi Ada,");
      expect(m.msg.text).toContain(SIGN_IN_CHANGES[c]);
      expect(m.msg.text).toContain("https://app.example/account?tab=security");
      expect(m.msg.text).not.toContain("{{");
    }
  });
  it("greets without a name, works on a local address, and reports a mail that did not go out", async () => {
    site = "http://localhost:3000";
    expect(await tellMe({ email: "ada@acme.test", user_metadata: {} }, "passkey-added")).toBe(true);
    expect(sent[0]!.msg.text).toContain("Hi there,");
    ok = false;
    expect(await tellMe({ email: "ada@acme.test" }, "passkey-added")).toBe(false);
    expect(await tellSignInChange({ email: null }, "passkey-added")).toBe(false);
  });
});
