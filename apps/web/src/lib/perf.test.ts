import { describe, expect, it } from "vitest";
import { perfEntries, perfLinkClicked, perfLoadReady, perfLoadStart, perfNavCommitted, perfStep, sanitizePerfEntry, slowestStep } from "./perf";

describe("load-time tracking", () => {
  it("times a step and passes its result and its error through unchanged", async () => {
    perfLoadStart();
    expect(await perfStep("items", Promise.resolve(7))).toBe(7);
    await expect(perfStep("tags", Promise.reject(new Error("denied")))).rejects.toThrow("denied");
    const e = perfLoadReady("portfolio", perfLoadStart(), 0);
    expect(e.steps).toEqual({}); // the steps belong to the load that started them
  });

  it("an entry carries the screen, the steps and the three durations; a click makes the page time known", async () => {
    perfLinkClicked();
    perfNavCommitted();
    const started = perfLoadStart();
    await perfStep("items", new Promise((r) => setTimeout(r, 8)));
    await perfStep("crowd", Promise.resolve());
    const e = perfLoadReady("gantt", started, 120);
    expect(e).toMatchObject({ screen: "gantt", items: 120 });
    expect(e.navMs).not.toBeNull();
    expect(e.totalMs).toBeGreaterThanOrEqual(e.dataMs);
    expect(slowestStep(e)?.[0]).toBe("items");
    expect(perfEntries().at(-1)).toBe(e);
  });

  it("without a click (first load, reload, back) there is no page time and the total is the data load", () => {
    const e = perfLoadReady("reports", perfLoadStart(), 3);
    expect(e.navMs).toBeNull();
    expect(e.totalMs).toBe(e.dataMs);
  });

  it("an unknown screen is recorded as other, never as the address", () => {
    expect(perfLoadReady("00000000-0000-0000-0000-000000000000", perfLoadStart(), 0).screen).toBe("other");
  });

  it("the server keeps only known names and sane numbers, and drops anything else", () => {
    const ok = sanitizePerfEntry({ screen: "cards", navMs: 300, dataMs: 900, totalMs: 1200, items: 55, steps: { items: 400, crowd: 20 } });
    expect(ok).toEqual({ screen: "cards", navMs: 300, dataMs: 900, totalMs: 1200, items: 55, steps: { items: 400, crowd: 20 } });
    const dirty = sanitizePerfEntry({ screen: "cards", navMs: null, dataMs: 10, totalMs: 10, items: 1, email: "a@b.c", tenant: "t1", steps: { items: 5, "name of an initiative": 9, tags: "slow", crowd: -4 } });
    expect(dirty).toEqual({ screen: "cards", navMs: null, dataMs: 10, totalMs: 10, items: 1, steps: { items: 5 } });
    expect(JSON.stringify(dirty)).not.toMatch(/a@b\.c|t1|initiative/);
    expect(sanitizePerfEntry({ screen: "/w/some-account/portfolio", dataMs: 1, totalMs: 1 })).toBeNull();
    expect(sanitizePerfEntry({ screen: "cards", dataMs: Infinity, totalMs: 1 })).toBeNull();
    expect(sanitizePerfEntry({ screen: "cards", dataMs: 1, totalMs: 99_999_999 })).toBeNull();
    expect(sanitizePerfEntry("x")).toBeNull();
    expect(sanitizePerfEntry(null)).toBeNull();
  });
});
