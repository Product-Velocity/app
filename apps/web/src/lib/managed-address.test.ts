import { describe, expect, it } from "vitest";
import { managedAddress } from "./managed-address";

const row = (tenant_name: string, allowed_until: string | null, domains = ["meridian.test"]) => ({ tenant_name, allowed_until, domains });

describe("a managed address", () => {
  it("is nobody's without a managing workspace", () => {
    expect(managedAddress([])).toEqual({ workspaces: [], domains: [], locked: false, until: null });
  });
  it("is open only when every workspace allows it, until the first one ends", () => {
    expect(managedAddress([row("A", "2027-01-05T00:00:00Z"), row("B", null)])).toMatchObject({ locked: true, until: null });
    expect(managedAddress([row("A", "2027-01-05T00:00:00Z"), row("B", "2027-01-03T00:00:00Z")])).toMatchObject({ workspaces: ["A", "B"], locked: false, until: "2027-01-03T00:00:00Z" });
  });
  it("names only domains that every workspace has", () => {
    expect(managedAddress([row("A", null, ["a.test", "m.test"]), row("B", null, ["m.test"])]).domains).toEqual(["m.test"]);
  });
});
