import { describe, expect, it } from "vitest";
import { FIELD_BY_KEY, panelSections } from "./index";
import { QUICK_EDIT_MAX, defaultQuickKeys, filledCount, groupOrder, isEmptyValue, isPinnable, pinnableFields, quickEditKeys } from "./panel-layout";

const PHASES = ["Discover", "Define", "Build", "Test", "Experiment", "Roll-out", "Completed", "Sunset"];

describe("quick edit keys", () => {
  it("gives every phase a full set of editable, known fields", () => {
    for (const p of PHASES) {
      const keys = defaultQuickKeys(p);
      expect(keys).toHaveLength(QUICK_EDIT_MAX);
      expect(new Set(keys).size).toBe(keys.length);
      for (const k of keys) expect(FIELD_BY_KEY[k], `${p}: ${k}`).toBeDefined();
      for (const k of keys) expect(isPinnable(k), `${p}: ${k} must be editable now`).toBe(true);
    }
  });
  it("always pins Health and Initiative Status first", () => {
    for (const p of PHASES) expect(defaultQuickKeys(p).slice(0, 2)).toEqual(["health", "initiative_status"]);
  });
  it("uses the Build set for an unknown or missing phase", () => {
    expect(defaultQuickKeys(null)).toEqual(defaultQuickKeys("Build"));
    expect(defaultQuickKeys("Nonsense")).toEqual(defaultQuickKeys("Build"));
  });
  it("uses the person's own pins, dropping unknown, read-only and duplicate keys and keeping at most 8", () => {
    expect(quickEditKeys("Build", ["health", "health", "nope", "item_code", "g2m_quarter"])).toEqual(["health", "g2m_quarter"]);
    expect(quickEditKeys("Build", ["g2m_quarter", "tags"])).toEqual(["health", "g2m_quarter", "tags"]); // Health is always pinned, first
    const many = pinnableFields().slice(0, 20).map((f) => f.key);
    expect(quickEditKeys("Build", many)).toHaveLength(QUICK_EDIT_MAX);
  });
  it("falls back to the phase default when no custom pin survives", () => {
    expect(quickEditKeys("Test", ["nope"])).toEqual(defaultQuickKeys("Test"));
    expect(quickEditKeys("Test", [])).toEqual(defaultQuickKeys("Test"));
    expect(quickEditKeys("Test", null)).toEqual(defaultQuickKeys("Test"));
  });
  it("never pins a tracker-driven or computed field", () => {
    for (const k of ["status", "delivery_progress", "item_code", "last_synced"]) expect(isPinnable(k)).toBe(false);
  });
});

describe("group order", () => {
  const groups = panelSections().map((s) => s.group);
  it("keeps every group exactly once", () => {
    for (const p of PHASES) expect([...groupOrder(p, groups)].sort()).toEqual([...groups].sort());
  });
  it("puts What first in Build (Delivery has its own tabs) and Outcomes first at Completed", () => {
    expect(groupOrder("Build", groups)[0]).toBe("What");
    expect(groupOrder("Completed", groups)[0]).toBe("Outcomes");
  });
  it("puts a group the layout does not know last", () => {
    expect(groupOrder("Build", [...groups, "Brand new"]).at(-1)).toBe("Brand new");
  });
});

describe("filled counts", () => {
  it("treats null, blank text and an empty list as empty", () => {
    for (const v of [null, undefined, "", []]) expect(isEmptyValue(v)).toBe(true);
    for (const v of [0, "x", false, ["a"]]) expect(isEmptyValue(v)).toBe(false);
  });
  it("counts the fields that have a value and skips the ones read apart (lists)", () => {
    const fields = [FIELD_BY_KEY.health!, FIELD_BY_KEY.g2m_quarter!, FIELD_BY_KEY.tags!];
    expect(filledCount(fields, { health: "On track", g2m_quarter: null, tags: undefined })).toEqual({ filled: 1, of: 2 });
  });
});

import { activitySources, filterActivity, groupActivityByDay } from "./panel-layout";
describe("activity filters and days", () => {
  const ev = [
    { at: "2026-12-06T10:00:00", via: "UI", actorId: "u1", n: 1 },
    { at: "2026-12-06T08:00:00", via: "MCP", actorId: "u1", n: 2 },
    { at: "2026-12-05T09:00:00", via: "GitHub webhook", actorId: null, n: 3 },
    { at: "2026-11-30T09:00:00", via: "UI", actorId: "u2", n: 4 },
  ];
  it("lists the sources that are there", () => expect(activitySources(ev)).toEqual(["UI", "MCP", "GitHub webhook"]));
  it("filters by source and by person; the system is its own person", () => {
    expect(filterActivity(ev, { via: "UI" }).map((e) => e.n)).toEqual([1, 4]);
    expect(filterActivity(ev, { actorId: "u1" }).map((e) => e.n)).toEqual([1, 2]);
    expect(filterActivity(ev, { actorId: "system" }).map((e) => e.n)).toEqual([3]);
    expect(filterActivity(ev, { via: "UI", actorId: "u2" }).map((e) => e.n)).toEqual([4]);
    expect(filterActivity(ev, {})).toHaveLength(4);
  });
  it("groups by day, newest first, with Today and Yesterday named", () => {
    const g = groupActivityByDay(ev, new Date("2026-12-06T12:00:00"));
    expect(g.map((x) => x.label)).toEqual(["Today", "Yesterday", "30 Nov 2026"]);
    expect(g[0]!.events.map((e) => e.n)).toEqual([1, 2]);
  });
});

import { groupBursts, jiraActorOf, type ActivityEvent } from "./index";
describe("activity bursts and Jira names", () => {
  const ev = (id: number, field: string, at: string, via = "system", actorId: string | null = null): ActivityEvent => ({ id, at, actorId, via, entity: "items", entityId: "i", kind: "changed", field, label: field, old: "a", new: "b" });
  it("folds the system's own fields under the change that caused them", () => {
    const [b] = groupBursts([ev(5, "status", "2026-12-05T07:09:05Z"), ev(4, "status_changed_at", "2026-12-05T07:09:05Z"), ev(3, "last_edited_by", "2026-12-05T07:09:05Z"), ev(2, "last_synced_at", "2026-12-05T07:09:06Z")]);
    expect(b!.events.map((e) => e.field)).toEqual(["status"]);
    expect(b!.system).toHaveLength(3);
  });
  it("keeps different sources, people and moments apart, and never folds a lone system change", () => {
    const g = groupBursts([ev(3, "status", "2026-12-05T07:09:05Z"), ev(2, "status", "2026-12-05T07:09:05Z", "UI", "u1"), ev(1, "last_synced_at", "2026-12-04T07:09:05Z")]);
    expect(g).toHaveLength(3);
    expect(g[2]!.events.map((e) => e.field)).toEqual(["last_synced_at"]);
    expect(g[2]!.system).toEqual([]);
  });
  it("names the Jira person who moved the issue, else who moved its children since the last change", () => {
    const records = [
      { issue_key: "RR-13", to_status: "Done", changed_at: "2026-12-05T07:09:00Z", actor_name: "Alba Casillas" },
      { issue_key: "RR-14", to_status: "Done", changed_at: "2026-12-05T06:00:00Z", actor_name: "Sam Child" },
    ];
    expect(jiraActorOf(records, { issueKey: "RR-13", children: [] }, { at: "2026-12-05T07:09:05Z", to: "Done" }, "")).toBe("Alba Casillas");
    expect(jiraActorOf(records, { issueKey: "RR-1", children: ["RR-14"] }, { at: "2026-12-05T07:09:05Z", to: "Done" }, "2026-12-04T00:00:00Z")).toBe("Sam Child");
    expect(jiraActorOf(records, { issueKey: null, children: [] }, { at: "2026-12-05T07:09:05Z", to: "Done" }, "")).toBeNull();
  });
});
