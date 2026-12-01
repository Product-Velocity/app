import { describe, expect, it } from "vitest";
import { parseWorkspaceTab, WORKSPACE_TABS, workspaceTabHref } from "./workspace-tabs";

describe("workspace tabs", () => {
  it("reads a known section and falls back to the overview for anything else", () => {
    expect(parseWorkspaceTab("general")).toBe("general");
    expect(parseWorkspaceTab(["projects", "general"])).toBe("projects");
    expect(parseWorkspaceTab("nope")).toBe("overview");
    expect(parseWorkspaceTab(undefined)).toBe("overview");
    expect(parseWorkspaceTab("__proto__")).toBe("overview");
  });
  it("gives every section its own address, the overview the bare one", () => {
    expect(workspaceTabHref("overview")).toBe("/settings/workspace");
    expect(new Set(WORKSPACE_TABS.map((t) => workspaceTabHref(t.id))).size).toBe(WORKSPACE_TABS.length);
    expect(workspaceTabHref("projects")).toBe("/settings/workspace?tab=projects");
  });
});
