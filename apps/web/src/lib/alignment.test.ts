import { describe, expect, it } from "vitest";
import { NEXT_STATE, parseGroups, validateSettings } from "./alignment";

const base = { name: "Q1 priorities", method: "coins", groups: "Engineering\nSales", weighting: "equal", excluded: [], coinsTotal: 100, coinsMax: 30, showResults: false, retention: 12, closesAt: "" };
const now = Date.parse("2026-10-24T10:00:00Z");

describe("groups", () => {
  it("one name per line; blanks and duplicates dropped; stable ids", () => {
    expect(parseGroups(" Engineering \n\nSales\nsales\nNorth America")).toEqual([{ id: "engineering", name: "Engineering" }, { id: "sales", name: "Sales" }, { id: "north-america", name: "North America" }]);
  });
  it("needs at least one and at most twelve", () => {
    expect(parseGroups("  \n ")).toMatchObject({ error: expect.any(String) });
    expect(parseGroups(Array.from({ length: 13 }, (_, i) => `G${i}`).join("\n"))).toMatchObject({ error: expect.any(String) });
  });
});

describe("settings", () => {
  it("accepts a good form and normalises it", () => {
    const r = validateSettings({ ...base, closesAt: "2026-11-01T09:00:00Z", showResults: "on" }, now);
    expect(r).toMatchObject({ ok: true, settings: { name: "Q1 priorities", weighting: "equal", showResults: true, closesAt: "2026-11-01T09:00:00.000Z" } });
  });
  it("refuses the things the database would", () => {
    expect(validateSettings({ ...base, name: "  " }, now)).toMatchObject({ ok: false });
    expect(validateSettings({ ...base, method: "vote" }, now)).toMatchObject({ ok: false });
    expect(validateSettings({ ...base, coinsMax: 120 }, now)).toMatchObject({ ok: false });
    expect(validateSettings({ ...base, coinsTotal: 5 }, now)).toMatchObject({ ok: false });
    expect(validateSettings({ ...base, retention: 0 }, now)).toMatchObject({ ok: false });
    expect(validateSettings({ ...base, closesAt: "2026-10-01T09:00:00Z" }, now)).toMatchObject({ ok: false, error: expect.stringContaining("future") });
    expect(validateSettings({ ...base, excluded: ["engineering", "sales"] }, now)).toMatchObject({ ok: false });
  });
  it("ignores excluded ids that are not groups of the session", () => {
    expect(validateSettings({ ...base, excluded: ["sales", "ghost"] }, now)).toMatchObject({ ok: true, settings: { excluded: ["sales"] } });
  });
});

describe("states", () => {
  it("go forward one step at a time and archived is the end", () => {
    expect(NEXT_STATE.draft?.to).toBe("open");
    expect(NEXT_STATE.open?.to).toBe("closed");
    expect(NEXT_STATE.closed?.to).toBe("archived");
    expect(NEXT_STATE.archived).toBeNull();
  });
});

describe("consent wording names product managers (issue #592)", () => {
  it("says admins and product managers can see who gave which answers, under a version the database accepts for Creators", async () => {
    const { CONSENT_LINES, CONSENT_VERSION } = await import("./alignment");
    expect(CONSENT_LINES.join(" ")).toMatch(/admins and product managers.*Creator.*can see who gave which answers/);
    // the migration lets a Creator open names only for participants who agreed to this version or a later one
    expect(CONSENT_VERSION >= "2026-11-v2").toBe(true);
  });
});

describe("voterStartCopy (#756)", () => {
  it("gives second-person welcoming copy and method bullets for all four methods", async () => {
    const { METHODS, voterStartCopy } = await import("./alignment");
    for (const m of METHODS) {
      const c = voterStartCopy(m.value, { itemCount: 3, coinsTotal: 100, coinsMax: 30 });
      expect(c.eyebrow).toBe("Shape what comes next");
      expect(c.pills[0]).toBe("3 initiatives");
      expect(c.intro).toContain("your perspective");
      expect(c.bullets.length).toBeGreaterThanOrEqual(2);
      expect(c.reassurance).toContain("Anonymous to other participants");
    }
    expect(voterStartCopy("coins", { itemCount: 4, coinsTotal: 50, coinsMax: 20 }).bullets[0]!.text).toContain("20 coins");
    expect(voterStartCopy("top5_duels", { itemCount: 3, coinsTotal: 100, coinsMax: 30 }).bullets[0]!.text).toContain("3 initiatives");
  });
});

describe("consent wording for a session that shows each group its own result (issue #746, slice 4)", () => {
  it("has its own, later version that the Creator rule still accepts, and says a small group's result is visible to it", async () => {
    const { CONSENT_VERSION, CONSENT_VERSION_GROUP_RESULT, CONSENT_GROUP_RESULT_LINE, consentVersionFor } = await import("./alignment");
    expect(consentVersionFor(false)).toBe(CONSENT_VERSION);
    expect(consentVersionFor(true)).toBe(CONSENT_VERSION_GROUP_RESULT);
    expect(CONSENT_VERSION_GROUP_RESULT > CONSENT_VERSION).toBe(true);
    expect(CONSENT_GROUP_RESULT_LINE).toMatch(/your group.*even if the group is small.*Other groups never see it/);
  });
});
