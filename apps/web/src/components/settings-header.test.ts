import { describe, expect, it } from "vitest";
import { parseTab, tabHref } from "./settings-header";

const TABS = [{ id: "a", label: "A" }, { id: "b", label: "B" }] as const;

describe("settings sections", () => {
  it("falls back to the first section for a missing, repeated or unknown value", () => {
    expect(parseTab(TABS, undefined)).toBe("a");
    expect(parseTab(TABS, "nope")).toBe("a");
    expect(parseTab(TABS, ["b", "a"])).toBe("b");
  });
  it("keeps the page's own address for the first section, so old links work", () => {
    expect(tabHref("/x", TABS, "a")).toBe("/x");
    expect(tabHref("/x", TABS, "b")).toBe("/x?tab=b");
  });
});
