import { describe, expect, it } from "vitest";
import { dailyTotals, summarizeOps, type OpsRow } from "./usage-stats";

const row = (tenant: string, day: string, writes: number, via: Record<string, number>, extra: Partial<OpsRow> = {}): OpsRow => ({
  tenant_id: tenant, tenant_name: tenant.toUpperCase(), day, writes, writers: 1, writes_by_via: via, ai_calls: 0, ai_items: 0, emails: 0, sync_events: 0, sync_errors: 0, ...extra,
});

describe("summarizeOps", () => {
  it("sums per workspace, finds the busiest day, splits by source and sorts by changes", () => {
    const s = summarizeOps([
      row("a", "2026-11-28", 10, { UI: 6, MCP: 4 }),
      row("a", "2026-11-29", 30, { UI: 5, "GitHub webhook": 25 }, { sync_events: 25, sync_errors: 2 }),
      row("b", "2026-11-29", 100, { import: 100 }, { emails: 3 }),
    ]);
    expect(s.map((x) => x.tenantId)).toEqual(["b", "a"]);
    expect(s[1]!).toMatchObject({ changes: 40, busiestDay: "2026-11-29", busiestChanges: 30, syncEvents: 25, syncErrors: 2 });
    expect(s[1]!.bySource).toEqual({ UI: 11, MCP: 4, "GitHub webhook": 25 });
    expect(s[0]!).toMatchObject({ emails: 3, bySource: { import: 100 } });
  });
  it("is empty for no rows", () => { expect(summarizeOps([])).toEqual([]); });
});

describe("dailyTotals", () => {
  it("fills the window with zeros and adds workspaces together", () => {
    const t = dailyTotals([{ day: "2026-11-29", writes: 3 }, { day: "2026-11-29", writes: 4 }, { day: "2026-11-27", writes: 1 }], "2026-11-30", 4);
    expect(t).toEqual([{ day: "2026-11-27", writes: 1 }, { day: "2026-11-28", writes: 0 }, { day: "2026-11-29", writes: 7 }, { day: "2026-11-30", writes: 0 }]);
  });
});
