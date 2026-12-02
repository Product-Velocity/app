import { describe, expect, it } from "vitest";
import { cellArgs, cellField, cellFromRow, changedCells, endOfDayUtc, planKeyFromName, type EntRow } from "./plan-matrix";

const row = (feature: string, enabled: boolean, mode: string): EntRow => ({ feature, enabled, limit_value: null, mode });
const form = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

describe("cellFromRow and cellArgs", () => {
  it("reads no row, or an enabled row, as On; a switched-off row as tracked or blocked by its mode", () => {
    expect(cellFromRow(undefined)).toBe("on");
    expect(cellFromRow(row("branding", true, "hard"))).toBe("on");
    expect(cellFromRow(row("branding", false, "track"))).toBe("off_tracked");
    expect(cellFromRow(row("branding", false, "soft"))).toBe("off_tracked");
    expect(cellFromRow(row("branding", false, "hard"))).toBe("off_blocked");
  });
  it("writes each state back the way it is read", () => {
    for (const s of ["on", "off_tracked", "off_blocked"] as const) {
      const a = cellArgs(s);
      expect(cellFromRow(row("branding", a.enabled, a.mode))).toBe(s);
    }
  });
});

describe("changedCells", () => {
  const current = { p1: { branding_voting: row("branding_voting", false, "hard") }, p2: {} };
  it("lists only the cells that differ from what is stored", () => {
    const f = form({
      [cellField("p1", "branding_voting")]: "off_blocked", // same
      [cellField("p1", "branding_app")]: "off_tracked", // changed (was On)
      [cellField("p2", "branding_voting")]: "on", // same (no row means On)
      [cellField("p2", "branding")]: "off_blocked", // changed
    });
    expect(changedCells(current, f, ["p1", "p2"])).toEqual([
      { planId: "p1", feature: "branding_app", state: "off_tracked" },
      { planId: "p2", feature: "branding", state: "off_blocked" },
    ]);
  });
  it("ignores unknown values, unknown features and plans that were not asked for", () => {
    const f = form({ [cellField("p1", "branding_app")]: "maybe", [cellField("p1", "made_up")]: "off_blocked", [cellField("p9", "branding")]: "off_blocked" });
    expect(changedCells(current, f, ["p1"])).toEqual([]);
  });
});

describe("planKeyFromName and endOfDayUtc", () => {
  it("makes a database-safe key from a name", () => {
    expect(planKeyFromName("Design Partner")).toBe("design_partner");
    expect(planKeyFromName("  Team +  ")).toBe("team");
    expect(planKeyFromName("Équipe 2")).toBe("equipe_2");
    expect(planKeyFromName("2025 Pilot")).toBe("");
    expect(planKeyFromName("!!")).toBe("");
    expect(planKeyFromName("x".repeat(80)).length).toBeLessThanOrEqual(40);
  });
  it("reads an end date as the end of that day, UTC, and ignores anything else", () => {
    expect(endOfDayUtc("2026-12-31")).toBe("2026-12-31T23:59:59.000Z");
    expect(endOfDayUtc("")).toBeNull();
    expect(endOfDayUtc("31/12/2026")).toBeNull();
    expect(endOfDayUtc("2026-13-45")).toBeNull();
  });
});
