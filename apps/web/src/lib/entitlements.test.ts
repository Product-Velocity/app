import { describe, expect, it } from "vitest";
import { brandUse, featureState, hasFeature } from "./entitlements";

type Row = Record<string, unknown>;
// a stand-in for the database: `tenant_has_feature` answers from a table of switched-off keys, `tenant_feature_state` from a table of states
const fake = (off: string[], states: Record<string, Row> = {}) => ({
  rpc: async (fn: string, args: { p_feature: string }) => {
    if (fn === "tenant_has_feature") return { data: !off.includes(args.p_feature) };
    if (fn === "tenant_feature_state") return { data: states[args.p_feature] ?? null };
    return { data: null };
  },
}) as never;

describe("brandUse", () => {
  it("is on everywhere when nothing is switched off", async () => {
    expect(await brandUse(fake([]), "t")).toEqual({ brand: true, app: true, voting: true });
  });
  it("lets the platform owner switch the interface and voting apart", async () => {
    expect(await brandUse(fake(["branding_voting"]), "t")).toEqual({ brand: true, app: true, voting: false });
    expect(await brandUse(fake(["branding_app"]), "t")).toEqual({ brand: true, app: false, voting: true });
  });
  it("turns both off when the brand itself is not in the plan", async () => {
    expect(await brandUse(fake(["branding"]), "t")).toEqual({ brand: false, app: false, voting: false });
  });
});

describe("hasFeature and featureState", () => {
  it("treat an unreadable answer as on and tracked, so a failed lookup never locks a screen", async () => {
    expect(await hasFeature({ rpc: async () => ({ data: null }) } as never, "t", "branding")).toBe(true);
    expect(await featureState(fake([]), "t", "branding")).toEqual({ enabled: true, limit: null, mode: "track", blocked: false });
  });
  it("reads a hard, switched-off feature as blocked", async () => {
    const s = await featureState(fake([], { branding_app: { enabled: false, limit: null, mode: "hard", blocked: true } }), "t", "branding_app");
    expect(s).toMatchObject({ enabled: false, mode: "hard", blocked: true });
  });
});
