import { describe, expect, it } from "vitest";
import { accountTabHref, parseAccountTab } from "./account-tabs";

describe("account tabs", () => {
  it("falls back to the profile and round-trips every tab", () => {
    expect(parseAccountTab(undefined)).toBe("profile");
    expect(parseAccountTab("nope")).toBe("profile");
    expect(parseAccountTab(["security", "x"])).toBe("security");
    expect(accountTabHref("profile")).toBe("/account");
    expect(accountTabHref("security")).toBe("/account?tab=security");
    expect(accountTabHref("workspaces", "left")).toBe("/account?tab=workspaces&status=left");
  });
});
