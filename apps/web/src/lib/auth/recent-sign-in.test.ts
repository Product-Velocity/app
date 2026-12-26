import { beforeEach, describe, expect, it, vi } from "vitest";

let ux = "v2";
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`to:${to}`); } }));
vi.mock("@/lib/session", () => ({ requestedUx: async () => ux }));
import { confirmIfAsked, requireRecentSignIn } from "./recent-sign-in";

const db = (data: unknown) => ({ rpc: async () => ({ data }) }) as never;

describe("a change that needs a recent sign-in", () => {
  beforeEach(() => { ux = "v2"; });
  it("sends the person to confirm and back, only when the database asked for it", async () => {
    await expect(confirmIfAsked({ code: "PV044" }, "/settings/members")).rejects.toThrow("to:/mfa?again=1&next=%2Fsettings%2Fmembers");
    await expect(confirmIfAsked({ code: "PV003" }, "/settings/members")).resolves.toBeUndefined();
    await expect(confirmIfAsked(null, "/settings/members")).resolves.toBeUndefined();
  });
  it("comes back to the version of the app the person was in", async () => {
    ux = "v1";
    await expect(confirmIfAsked({ code: "PV044" }, "/settings/members")).rejects.toThrow("next=%2Fv1%2Fsettings%2Fmembers");
  });
  it("asks before leaving for another service, also when the database cannot answer", async () => {
    await expect(requireRecentSignIn(db(true), "/x")).resolves.toBeUndefined();
    await expect(requireRecentSignIn(db(false), "/x")).rejects.toThrow("to:/mfa?again=1");
    await expect(requireRecentSignIn(db(null), "/x")).rejects.toThrow("to:/mfa?again=1");
  });
});
