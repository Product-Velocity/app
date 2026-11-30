import { describe, expect, it } from "vitest";
import { emptyReport, UNSET, BAR_DIMS, matchesReport } from "./reports";
import { REPORT_QUICK_FILTERS, reportFilterCount, reportQuickOn, toggleReportQuick } from "./report-quick-filters";

const ctx = { me: "u1", today: new Date(Date.UTC(2026, 10, 30)) }; // 30 November 2026: Q4 2026
const q = (id: string) => REPORT_QUICK_FILTERS.find((x) => x.id === id)!;

describe("report quick filters", () => {
  it("has more than the grid's, with unique ids and every dimension a real filter", () => {
    expect(REPORT_QUICK_FILTERS.length).toBeGreaterThan(10);
    expect(new Set(REPORT_QUICK_FILTERS.map((x) => x.id)).size).toBe(REPORT_QUICK_FILTERS.length);
    for (const x of REPORT_QUICK_FILTERS) expect(x.values(ctx).length, x.id).toBeGreaterThan(0);
  });
  it("this quarter and next quarter are read against today, across the year end", () => {
    expect(q("this-quarter").values(ctx)).toEqual(["Q4 2026"]);
    expect(q("next-quarter").values(ctx)).toEqual(["Q1 2027"]);
    const jan = { ...ctx, today: new Date(Date.UTC(2027, 0, 1)) };
    expect(q("this-quarter").values(jan)).toEqual(["Q1 2027"]);
    expect(q("next-quarter").values(jan)).toEqual(["Q2 2027"]);
  });
  it("turns on and off without touching the other filters, and two on one dimension add up (OR)", () => {
    const base = { ...emptyReport(), filters: { effort: ["XS"] } };
    const a = toggleReportQuick(base, q("this-quarter"), ctx);
    expect(a.filters).toEqual({ effort: ["XS"], quarter: ["Q4 2026"] });
    const b = toggleReportQuick(a, q("next-quarter"), ctx);
    expect(b.filters.quarter).toEqual(["Q4 2026", "Q1 2027"]);
    expect(reportQuickOn(b, q("this-quarter"), ctx) && reportQuickOn(b, q("next-quarter"), ctx)).toBe(true);
    const c = toggleReportQuick(b, q("this-quarter"), ctx);
    expect(c.filters.quarter).toEqual(["Q1 2027"]);
    expect(toggleReportQuick(c, q("next-quarter"), ctx).filters).toEqual({ effort: ["XS"] }); // the empty dimension is dropped
  });
  it("a value picked by hand is the same filter as the quick filter", () => {
    expect(reportQuickOn({ ...emptyReport(), filters: { moscow: ["Must"] } }, q("high-impact"), ctx)).toBe(true);
    expect(reportQuickOn({ ...emptyReport(), filters: { health: ["At Risk"] } }, q("attention"), ctx)).toBe(false); // only part of it
  });
  it("My initiatives is unavailable without a signed-in member", () => {
    const none = { ...ctx, me: null };
    expect(reportQuickOn(emptyReport(), q("mine"), none)).toBe(false);
    expect(toggleReportQuick(emptyReport(), q("mine"), none)).toEqual(emptyReport());
  });
  it("narrows the rows like the pickers do", () => {
    const rows = [
      { id: "a", g2m_quarter: "Q4 2026", health: "At Risk", moscow: "Must", product_manager: "u1" },
      { id: "b", g2m_quarter: "Q1 2027", health: "On Track", moscow: "Could", product_manager: "u2" },
      { id: "c", g2m_quarter: "", health: "Blocked", moscow: "Must", product_manager: "" },
    ];
    const ids = (s: ReturnType<typeof emptyReport>) => rows.filter((r) => matchesReport(r, s)).map((r) => r.id);
    let s = toggleReportQuick(emptyReport(), q("attention"), ctx);
    expect(ids(s)).toEqual(["a", "c"]);
    s = toggleReportQuick(s, q("high-impact"), ctx);
    expect(ids(s)).toEqual(["a", "c"]);
    s = toggleReportQuick(s, q("unscheduled"), ctx);
    expect(s.filters.quarter).toEqual([UNSET]);
    expect(ids(s)).toEqual(["c"]);
    expect(ids(toggleReportQuick(emptyReport(), q("mine"), ctx))).toEqual(["a"]);
  });
  it("counts a dimension once, and each chart pill", () => {
    const s = { ...emptyReport(), filters: { quarter: ["Q4 2026", "Q1 2027"], health: ["At Risk"] }, drill: [{ dim: "effort" as const, value: "XS" }] };
    expect(reportFilterCount(s, [...BAR_DIMS, "health"])).toBe(3);
    expect(reportFilterCount(emptyReport(), BAR_DIMS)).toBe(0);
  });
});
