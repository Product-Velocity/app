import { describe, expect, it } from "vitest";
import { needsSecondStep, signInStatus } from "./second-step";

const client = (rpc: unknown, aal: unknown = { currentLevel: "aal1", nextLevel: "aal1" }) =>
  ({ rpc: async () => rpc, auth: { mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: aal, error: null }) } } }) as never;

describe("signInStatus", () => {
  it("passes on what the database says", async () => {
    expect(await signInStatus(client({ data: [{ state: "ok", due_at: "2027-01-09T00:00:00Z" }], error: null }))).toEqual({ state: "ok", dueAt: "2027-01-09T00:00:00Z" });
    for (const state of ["code", "passkey", "setup"]) expect(await needsSecondStep(client({ data: [{ state, due_at: null }], error: null }))).toBe(true);
    expect(await needsSecondStep(client({ data: [{ state: "ok", due_at: null }], error: null }))).toBe(false);
  });
  it("still asks for the code when the database cannot answer", async () => {
    const down = { data: null, error: { code: "x" } };
    expect((await signInStatus(client(down, { currentLevel: "aal1", nextLevel: "aal2" }))).state).toBe("code");
    expect((await signInStatus(client(down, { currentLevel: "aal2", nextLevel: "aal2" }))).state).toBe("ok");
    expect((await signInStatus(client({ data: [{ state: "odd" }], error: null }, { currentLevel: "aal1", nextLevel: "aal2" }))).state).toBe("code");
  });
});
