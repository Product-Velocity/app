import { describe, expect, it, vi } from "vitest";
import { needsSecondStep } from "./second-step";

const client = (aal: unknown, rpc: unknown) => {
  const call = vi.fn().mockResolvedValue(rpc);
  return { call, supabase: { rpc: call, auth: { mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: aal, error: null }) } } } as never };
};

describe("needsSecondStep", () => {
  it("costs no request for people without two-factor or with the code entered", async () => {
    for (const aal of [{ currentLevel: "aal1", nextLevel: "aal1" }, { currentLevel: "aal2", nextLevel: "aal2" }, { currentLevel: "aal2", nextLevel: "aal1" }]) {
      const c = client(aal, { data: true, error: null });
      expect(await needsSecondStep(c.supabase)).toBe(false);
      expect(c.call).not.toHaveBeenCalled();
    }
  });
  it("asks the database when a code could be due, so a trusted passkey skips it", async () => {
    const aal = { currentLevel: "aal1", nextLevel: "aal2" };
    expect(await needsSecondStep(client(aal, { data: false, error: null }).supabase)).toBe(false);
    expect(await needsSecondStep(client(aal, { data: true, error: null }).supabase)).toBe(true);
  });
  it("fails closed", async () => {
    expect(await needsSecondStep(client({ currentLevel: "aal1", nextLevel: "aal2" }, { data: null, error: { code: "x" } }).supabase)).toBe(true);
  });
});
