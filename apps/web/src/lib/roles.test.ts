import { describe, expect, it } from "vitest";
import { ROLES, canOpenWorkspaceSettings } from "./roles";

describe("canOpenWorkspaceSettings (issue #764)", () => {
  it("lets an Account Admin in", () => {
    expect(canOpenWorkspaceSettings({ role: "admin", platform: null })).toBe(true);
  });
  it("keeps every other role out", () => {
    for (const role of ROLES.filter((r) => r !== "admin")) {
      expect(canOpenWorkspaceSettings({ role, platform: null })).toBe(false);
    }
  });
  it("lets platform staff in while they are inside the account", () => {
    expect(canOpenWorkspaceSettings({ role: "viewer", platform: { level: "read" } })).toBe(true);
  });
});
