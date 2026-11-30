import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** The harness has 42 items (item i, counting from 0): phase cycles Discover, Define, Build, Test; every seventh from the 7th is archived. */
const N = 42;
const items = Array.from({ length: N }, (_, i) => ({ i, phase: ["Discover", "Define", "Build", "Test"][i % 4]!, archived: i % 7 === 6, quarter: ["Q3 2027", "Q4 2027", null][i % 3] ?? null, core: i % 5 === 0 || i % 2 === 0 }));
const live = items.filter((x) => !x.archived);

const open = async (page: Page, query = "") => {
  await page.goto(`/dev/reports?n=${N}${query}`);
  await page.waitForSelector(".reports");
};
const summary = (page: Page) => page.locator(".page-head [role=status]");
const filterBtn = (page: Page) => page.getByRole("button", { name: /^Filter:/ });
/** Adds a value to one filter of the panel (opening the panel first when it is closed). */
const addFilter = async (page: Page, dim: string, label: string) => {
  const panel = page.getByRole("group", { name: "Filters", exact: true });
  if (!(await panel.isVisible())) await filterBtn(page).click();
  await panel.getByRole("group", { name: dim, exact: true }).getByLabel(`Add ${dim}`).selectOption({ label });
};
const removeFilter = (page: Page, dim: string, label: string) => page.getByRole("button", { name: `Remove ${label} from ${dim}`, exact: true }).click();
const rowsShown = (page: Page) => page.locator('section[aria-label="Initiatives"] .rp-table tbody tr');

test("shows every live initiative, archived ones only with the toggle", async ({ page }) => {
  await open(page);
  await expect(summary(page)).toHaveText(`${live.length} of ${N} initiatives`);
  await expect(rowsShown(page)).toHaveCount(live.length);
  await filterBtn(page).click();
  await page.getByLabel("Include archived").check();
  await expect(rowsShown(page)).toHaveCount(N);
});

test("the filter bar narrows every chart and the grid, and shows a count badge", async ({ page }) => {
  await open(page);
  await filterBtn(page).click();
  await page.getByRole("group", { name: "Initiative Phase" }).getByLabel("Add Initiative Phase").selectOption("Build");
  const build = live.filter((x) => x.phase === "Build").length;
  await expect(rowsShown(page)).toHaveCount(build);
  await expect(filterBtn(page)).toContainText("1 active");
  await expect(page.locator(".page-pills .token-chip")).toHaveText(/Initiative Phase: Build/);
  // the Product Manager x Phase chart now has a Build segment only
  await expect(page.locator('section[aria-label="Initiatives by Product Manager and Phase"] .rp-legend-item')).toHaveText(["Build"]);
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(rowsShown(page)).toHaveCount(live.length);
  await expect(filterBtn(page)).toContainText("None");
});

test("quick filters: This quarter and Next quarter are read against today, and add up on the one field", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2027-08-15T10:00:00"));
  await open(page);
  const inQuarter = (q: string) => live.filter((x) => x.quarter === q).length;
  await filterBtn(page).click();
  const thisQ = page.getByRole("button", { name: /^This quarter/ }), nextQ = page.getByRole("button", { name: /^Next quarter/ });
  await expect(thisQ).toContainText("Q3 2027");
  await expect(nextQ).toContainText("Q4 2027");
  await thisQ.click();
  await expect(thisQ).toHaveAttribute("aria-pressed", "true");
  await expect(rowsShown(page)).toHaveCount(inQuarter("Q3 2027"));
  await expect(page.locator(".page-pills .token-chip")).toHaveText(/Planned Quarter: Q3 2027/);
  await nextQ.click();
  await expect(rowsShown(page)).toHaveCount(inQuarter("Q3 2027") + inQuarter("Q4 2027"));
  await expect(page.locator(".page-pills .token-chip")).toHaveText(/Planned Quarter: Q3 2027, Q4 2027/);
  expect(new URL(page.url()).searchParams.getAll("f.quarter")).toEqual(["Q3 2027", "Q4 2027"]);
  await thisQ.click();
  await expect(rowsShown(page)).toHaveCount(inQuarter("Q4 2027"));
  await expect(thisQ).toHaveAttribute("aria-pressed", "false");
  // the same value picked by hand is the same filter, so the quick filter shows as on
  await page.getByRole("group", { name: "Planned Quarter" }).getByLabel("Add Planned Quarter").selectOption("Q3 2027");
  await expect(thisQ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/initiatives match/)).toContainText(String(inQuarter("Q3 2027") + inQuarter("Q4 2027")));
});

test("the filter panel holds every filter: quick filters, a picker for each field and the two switches; the old bar is gone", async ({ page }) => {
  await open(page);
  await expect(page.locator(".rp-filters")).toHaveCount(0);
  await filterBtn(page).click();
  const panel = page.getByRole("group", { name: "Filters", exact: true });
  for (const name of ["This quarter", "Next quarter", "Unscheduled", "My initiatives", "No Product Manager", "Discover and Define", "Build and Test", "Experiment and Roll-out", "Active", "On hold", "Needs attention", "On Track", "High impact"]) {
    await expect(panel.getByRole("button", { name }), name).toBeVisible();
  }
  for (const dim of ["Product Manager", "Engineering Manager", "Initiative Phase", "Focus Area", "Team", "Planned Quarter", "Effort", "Initiative Group", "Objective", "Key Result", "Business Line", "Initiative Status"]) {
    await expect(panel.getByRole("group", { name: dim, exact: true }), dim).toBeVisible();
  }
  await expect(panel.getByLabel("Include archived")).not.toBeChecked();
  await expect(panel.getByLabel("Include AI drafts")).toBeChecked();
  // Export stays on the toolbar, on the right of the Filter button, like the other screens
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeVisible();
});

test("a quick filter and a chart click combine, and Clear all leaves the two switches as they were", async ({ page }) => {
  await open(page);
  await filterBtn(page).click();
  await page.getByLabel("Include archived").check();
  await page.getByRole("button", { name: /^High impact/ }).click();
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByRole("button", { name: /^High impact/ })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Include archived")).toBeChecked();
});

test("clicking a segment adds pills, clicking it again removes them, and the address keeps the drill-down", async ({ page }) => {
  await open(page);
  const chart = page.locator('section[aria-label="Initiatives by Product Manager and Phase"]');
  const seg = chart.locator(".rp-seg").first();
  const label = (await seg.getAttribute("aria-label"))!; // "ana@example.test, Discover: 3"
  const count = Number(label.split(": ")[1]);
  await seg.click();
  await expect(page.locator(".rp-pill")).toHaveCount(2);
  await expect(rowsShown(page)).toHaveCount(count);
  await expect(page).toHaveURL(/[?&]d=/);
  // a copied address shows the same drill-down
  const url = page.url();
  await page.goto(url);
  await page.waitForSelector(".reports");
  await expect(page.locator(".rp-pill")).toHaveCount(2);
  await expect(rowsShown(page)).toHaveCount(count);
  await page.locator('section[aria-label="Initiatives by Product Manager and Phase"] .rp-seg-on').click();
  await expect(page.locator(".rp-pill")).toHaveCount(0);
  await expect(rowsShown(page)).toHaveCount(live.length);
});

test("Planned Quarter filter keeps Unscheduled apart and full year selects the four quarters", async ({ page }) => {
  await open(page);
  await addFilter(page, "Planned Quarter", "Unscheduled");
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => x.quarter === null).length);
  await removeFilter(page, "Planned Quarter", "Unscheduled");
  await page.getByRole("button", { name: "Full year 2027" }).click();
  for (const q of ["Q1", "Q2", "Q3", "Q4"]) await expect(page.getByRole("button", { name: `Remove ${q} 2027 from Planned Quarter` })).toBeVisible();
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => x.quarter !== null).length);
});

test("a multi-team initiative counts once per team and the chart says so", async ({ page }) => {
  await open(page);
  const chart = page.locator('section[aria-label="Initiatives by Group and Team"]');
  await expect(chart.locator(".rp-note")).toContainText("once per team");
  const mobile = live.filter((x) => x.i % 5 === 0).length;
  const labels = await chart.locator(".rp-seg").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));
  const sum = labels.filter((l) => l.includes(", Mobile: ")).reduce((n, l) => n + Number(l.split(": ").pop()), 0);
  expect(sum).toBe(mobile);
});

test("no matches shows the empty message in every module and keeps the layout", async ({ page }) => {
  await open(page, "&f.initiative_phase=Build&d=initiative_phase:Discover");
  await expect(page.getByText("No data matching current filters")).toHaveCount(11); // one more since the Build time card (issue #480)
  await expect(filterBtn(page)).toContainText("2 active"); // the Build filter and the Discover pill
});

test("CSV has exactly the filtered rows and no commercial column", async ({ page }) => {
  await open(page, "&f.initiative_phase=Build");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Export CSV/ }).click()]);
  const text = (await (await import("node:fs/promises")).readFile((await download.path())!, "utf8")).replace(/^﻿/, "");
  const lines = text.trim().split(/\r?\n/);
  expect(lines.length - 1).toBe(live.filter((x) => x.phase === "Build").length);
  expect(lines[0]).toContain("Initiative Name");
  expect(lines[0]).not.toMatch(/Value|Confidence|Decision|Customer/);
});

test("keyboard: a segment is reachable and Enter filters", async ({ page }) => {
  await open(page);
  await page.locator(".rp-seg").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".rp-pill").first()).toBeVisible();
});

test("has no accessibility violations", async ({ page }) => {
  await open(page);
  const r = await new AxeBuilder({ page }).include(".reports").analyze();
  expect(r.violations.map((v) => v.id + ": " + v.nodes.map((n) => n.target).join(" | "))).toEqual([]);
});

// ---- step 2: Time to Market and the timeline
/** Discovery starts on day i; Start Date is 5 days later; every third item went to market 60 + (i % 4) * 10 days after discovery. */
const done = live.filter((x) => x.i % 3 === 0).map((x) => 60 + (x.i % 4) * 10);
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const kpi = (page: Page, name: string) => page.locator(`[data-kpi="${name}"]`);
type ChartsWindow = { __charts: Record<string, { convertToPixel: (f: object, v: unknown) => number | number[] }> };
/** Click where the chart draws a value: its pixel position inside the chart box. */
const clickAt = async (page: Page, chart: string, finder: object, value: unknown) => {
  await page.locator(`[data-chart="${chart}"]`).evaluate((e) => e.scrollIntoView({ block: "start" })); // a tall chart: its first line must be on screen
  const px = await page.evaluate(([c, f, v]) => (window as unknown as ChartsWindow).__charts[c as string]!.convertToPixel(f as object, v), [chart, finder, value] as const);
  const box = (await page.locator(`[data-chart="${chart}"]`).boundingBox())!;
  const [x, y] = px as number[];
  await page.mouse.click(box.x + x!, box.y + y!);
};

test("Time to Market card shows median, average, how many were counted and how many were left out", async ({ page }) => {
  await open(page);
  await expect(kpi(page, "count")).toHaveText(String(done.length));
  await expect(kpi(page, "excluded")).toHaveText(String(live.length - done.length));
  await expect(kpi(page, "median")).toHaveText(String(Math.round(med(done) * 10) / 10));
  await expect(kpi(page, "average")).toHaveText(String(Math.round((done.reduce((a, b) => a + b, 0) / done.length) * 10) / 10));
});

// ---- build time (issue #480): every third item from the 2nd has a build time of 14 + (i % 4) * 7 days; the even ones also an estimate of 3 weeks
const built = live.filter((x) => x.i % 3 === 1).map((x) => ({ ...x, days: 14 + (x.i % 4) * 7 }));
const weeksOf = (days: number) => Math.round((days / 7) * 10) / 10;
const buildKpi = (page: Page, name: string) => page.locator(`[data-kpi="build-${name}"]`);

test("Build time card shows median and average weeks, how many were counted, how many are still building, and the share of the estimate", async ({ page }) => {
  await open(page);
  const weeks = built.map((x) => weeksOf(x.days));
  await expect(buildKpi(page, "count")).toHaveText(String(built.length));
  await expect(buildKpi(page, "still")).toHaveText(String(live.length - built.length)); // started building (every item has a Start Building) and no end yet: never counted as zero
  await expect(buildKpi(page, "median")).toHaveText(String(Math.round(med(weeks) * 10) / 10));
  await expect(buildKpi(page, "average")).toHaveText(String(Math.round((weeks.reduce((a, b) => a + b, 0) / weeks.length) * 10) / 10));
  const pct = built.filter((x) => x.i % 2 === 0).map((x) => Math.round((weeksOf(x.days) / 3) * 100));
  await expect(buildKpi(page, "estimate")).toHaveText(`${Math.round(med(pct))}%`);
  await expect(page.getByText(`${pct.filter((v) => v > 100).length} of ${pct.length} took longer`)).toBeVisible();
});

test("the build time table lists exactly the counted initiatives, in weeks", async ({ page }) => {
  await open(page);
  const card = page.locator('section[aria-label="Build time"]');
  await card.getByText("Show as table").last().click();
  await expect(card.locator('table[aria-label="Build weeks of each initiative"] tbody tr')).toHaveCount(built.length);
  await expect(card.locator('table[aria-label="Build weeks of each initiative"] tbody tr').first()).toContainText(/\d+(\.\d)?/);
});

test("the Build time card follows the filters and has no accessibility violations", async ({ page }) => {
  await open(page);
  await addFilter(page, "Initiative Phase", "Build");
  const some = built.filter((x) => x.phase === "Build");
  await expect(buildKpi(page, "count")).toHaveText(String(some.length));
  const r = await new AxeBuilder({ page }).include('section[aria-label="Build time"]').analyze();
  expect(r.violations.map((v) => v.id + ": " + v.nodes.map((n) => n.target).join(" | "))).toEqual([]);
});

test("the dots table lists exactly the counted initiatives", async ({ page }) => {
  await open(page);
  const scatter = page.locator('[data-chart="ttm-scatter"]').locator("xpath=following-sibling::details");
  await scatter.locator("summary").click();
  await expect(scatter.locator("tbody tr")).toHaveCount(done.length);
});

test("Time to Market follows the filters and shows the empty message when nothing is left", async ({ page }) => {
  await open(page, "&f.initiative_phase=Build");
  const builds = live.filter((x) => x.phase === "Build" && x.i % 3 === 0).map((x) => 60 + (x.i % 4) * 10);
  await expect(kpi(page, "count")).toHaveText(String(builds.length));
  await open(page, "&f.initiative_phase=Build&d=initiative_phase:Discover");
  await expect(page.getByText("No data matching current filters")).toHaveCount(11); // one more since the Build time card (issue #480)
});

test("clicking a team bar filters everything like the other charts", async ({ page }) => {
  await open(page);
  await clickAt(page, "ttm-team", { xAxisIndex: 0, yAxisIndex: 0 }, [5, "Core"]);
  const pill = page.locator(".rp-pill");
  await expect(pill).toHaveText(/Team: Core/);
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => x.core).length);
  await pill.click();
  await expect(pill).toHaveCount(0);
});

test("clicking a dot opens the initiative", async ({ page }) => {
  await open(page);
  await page.locator('[data-chart="ttm-scatter"]').scrollIntoViewIfNeeded();
  const first = done.length > 0 ? live.find((x) => x.i % 3 === 0)! : null;
  const end = Date.UTC(2027, 1, 1) + (first!.i + 60 + (first!.i % 4) * 10) * 86_400_000;
  await clickAt(page, "ttm-scatter", { xAxisIndex: 0, yAxisIndex: 0 }, [end, 60 + (first!.i % 4) * 10]);
  await expect(page.getByTestId("item-panel")).toContainText("R-01");
});

test("timeline: pages in 30 at a time, switches scale and colour, and opens an initiative from a bar", async ({ page }) => {
  await open(page);
  const t = page.locator('section[aria-label="Timeline"]');
  await expect(t).toContainText(`Showing 30 of ${live.length} initiatives with dates`);
  await expect(t.locator(".rp-legend-item")).toContainText(["Discover", "Define", "Build"]);
  await t.getByRole("button", { name: "Colour by Health" }).click();
  await expect(t.locator(".rp-legend-item")).toContainText(["On Track"]);
  await t.getByRole("button", { name: "Quarters" }).click();
  await expect(t.getByRole("button", { name: "Quarters" })).toHaveAttribute("aria-pressed", "true");
  await t.getByRole("button", { name: /^Show \d+ more/ }).click();
  await expect(t).toContainText(`Showing ${live.length} of ${live.length}`);
  await clickAt(page, "timeline", { xAxisIndex: 0, yAxisIndex: 0 }, [Date.UTC(2027, 1, 5), 0]);
  await expect(page.getByTestId("item-panel")).toContainText("R-01");
});

// ---- step 3: Impact and Effort (version 1, with a placeholder for achieved impact)
test("Impact and Effort says how many initiatives have no Primary KR, and holds a placeholder for achieved impact", async ({ page }) => {
  await open(page);
  const withKr = live.filter((x) => x.i % 4 === 0).length;
  await expect(page.locator('[data-kpi="no-kr"]')).toHaveText(String(live.length - withKr));
  const t = page.locator('section[aria-label="Impact and Effort"]');
  await expect(t.getByTestId("impact-placeholder")).toContainText("phase 7");
  await expect(t.getByTestId("impact-placeholder")).toContainText("nothing here is estimated");
  await expect(t.getByRole("table", { name: "Primary KRs" }).locator("tbody tr")).toHaveCount(Math.min(15, withKr));
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeEnabled();
});

test("clicking an effort bar filters like the other charts, and the KR note follows the filters", async ({ page }) => {
  await open(page);
  await clickAt(page, "impact-effort", { xAxisIndex: 0, yAxisIndex: 0 }, ["XS", 1]);
  await expect(page.locator(".rp-pill")).toHaveText(/Effort: XS/);
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => x.i % 5 === 0).length);
  await expect(page.locator('[data-kpi="no-kr"]')).toHaveText(String(live.filter((x) => x.i % 5 === 0 && x.i % 4 !== 0).length));
});

// ---- step 4: overview donuts, Team by Phase, percent view, Engineering Manager
const em = (i: number) => (i % 6 === 0 ? null : `u${(i % 5) + 1}`);

test("Engineering Manager filters the list like Product Manager and is a column", async ({ page }) => {
  await open(page);
  await addFilter(page, "Engineering Manager", "ana@example.test");
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => em(x.i) === "u1").length);
  await expect(page.getByRole("columnheader", { name: "Engineering Manager" })).toBeVisible();
  await removeFilter(page, "Engineering Manager", "ana@example.test");
  await addFilter(page, "Engineering Manager", "No Engineering Manager");
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => em(x.i) === null).length);
});

test("the overview draws a donut for each field with more than one value and names the single-valued ones", async ({ page }) => {
  await open(page);
  const o = page.locator('section[aria-label="Overview"]');
  await expect(o.locator('[data-chart^="donut-"]')).toHaveCount(4); // status, phase, team, MoSCoW; Focus Area is empty everywhere
  await expect(o).toContainText(`Focus Area: Not set (all ${live.length})`);
  await o.getByText("Show as table").click();
  await expect(o.getByRole("table", { name: "Overview shares" }).locator("tbody tr").first()).toBeVisible();
});

test("clicking a donut slice filters like any other chart", async ({ page }) => {
  await open(page);
  const chart = page.locator('[data-chart="donut-moscow"]');
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!;
  const must = live.filter((x) => x.i % 4 === 0).length;
  // where ECharts drew the first slice (its own layout: screen angles, clockwise, 12 o clock is 3π/2)
  const l = await page.evaluate(() => (window as unknown as { __charts: Record<string, { getModel: () => { getSeriesByIndex: (i: number) => { getData: () => { getItemLayout: (i: number) => { cx: number; cy: number; r0: number; r: number; startAngle: number; endAngle: number } } } } }> }).__charts["donut-moscow"]!.getModel().getSeriesByIndex(0).getData().getItemLayout(0));
  const mid = (l.startAngle + l.endAngle) / 2, r = (l.r0 + l.r) / 2;
  await page.mouse.click(box.x + l.cx + r * Math.cos(mid), box.y + l.cy + r * Math.sin(mid));
  await expect(page.locator(".rp-pill")).toHaveText(/MoSCoW: Must/);
  await expect(rowsShown(page)).toHaveCount(must);
});

test("Initiatives by Team and Phase counts per team and filters on both", async ({ page }) => {
  await open(page);
  const chart = page.locator('section[aria-label="Initiatives by Team and Phase"]');
  await expect(chart.locator(".rp-note")).toContainText("once per team");
  const total = await chart.locator(".rp-seg").evaluateAll((els) => els.reduce((n, e) => n + Number(e.getAttribute("aria-label")!.split(": ").pop()), 0));
  expect(total).toBe(live.reduce((n, x) => n + (x.i % 5 === 0 ? 2 : x.i % 2 === 0 ? 1 : 1), 0)); // two teams, one team, or none (counted as "No team")
  await chart.locator(".rp-seg").first().click();
  await expect(page.locator(".rp-pill")).toHaveCount(2);
});

test("the percent view makes every bar 100%, says the share in each segment and is kept in the address", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Share of each bar (%)" }).click();
  await expect(page).toHaveURL(/pct=1/);
  const chart = page.locator('section[aria-label="Initiatives by Product Manager and Phase"]');
  await expect(chart.locator(".rp-seg").first()).toHaveText(/^\d+%$/);
  await expect(chart.locator(".rp-seg").first()).toHaveAttribute("aria-label", /: \d+ \(\d+%\)$/);
  const widths = await chart.locator(".rp-row .rp-bar").evaluateAll((els) => els.map((e) => (e as HTMLElement).style.width));
  expect(new Set(widths)).toEqual(new Set(["100%"]));
  await page.reload();
  await page.waitForSelector(".reports");
  await expect(page.getByRole("button", { name: "Share of each bar (%)" })).toHaveAttribute("aria-pressed", "true");
});

test("a list of reports sits next to the title; Overview opens first and Roadmap Health keeps the filters and the address", async ({ page }) => {
  await open(page);
  const list = page.getByRole("group", { name: "Report", exact: true });
  await expect(list.getByRole("button")).toHaveText(["Overview", "Roadmap Health", "Gate history", "Changes", "Velocity", "OKRs"]);
  await expect(list.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('section[aria-label="Initiatives by Product Manager and Phase"]')).toBeVisible();
  await list.getByRole("button", { name: "Roadmap Health" }).click();
  await expect(page).toHaveURL(/report=health/);
  await expect(page.locator('section[aria-label="Initiatives by Product Manager and Phase"]')).toHaveCount(0);
  // statuses cycle Active, On hold, Cancelled from item 0; archived items stay out by default
  const active = live.filter((x) => x.i % 3 === 0).length;
  await expect(page.locator('[data-kpi="active"]')).toHaveText(String(active));
  await expect(page.locator('section[aria-label="Active initiatives"] tbody tr')).toHaveCount(active);
  // a filter set here stays when going back to Overview, and Overview has no report in the address
  await addFilter(page, "Initiative Phase", "Build");
  await page.keyboard.press("Escape");
  await list.getByRole("button", { name: "Overview" }).click();
  await expect(page).not.toHaveURL(/report=/);
  await expect(rowsShown(page)).toHaveCount(live.filter((x) => x.phase === "Build").length);
});

test("Roadmap Health opens straight from its address and has no accessibility violations", async ({ page }) => {
  await open(page, "&report=health");
  await expect(page.getByRole("group", { name: "Report" }).getByRole("button", { name: "Roadmap Health" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('section[aria-label="Aging by phase"]')).toBeVisible();
  const results = await new AxeBuilder({ page }).include(".reports").analyze();
  expect(results.violations).toEqual([]);
});

test("Gate history counts requests and outcomes per gate, the wait to decide and the wait to start building, with no per-person figures", async ({ page }) => {
  await open(page, "&report=gates");
  await page.getByText("Show all figures per gate as a table").click();
  const table = page.getByRole("table", { name: "Decisions per gate" });
  await expect(table).toBeVisible();
  const gateB = table.getByRole("row", { name: /Gate B: Define to Build/ });
  // requested 4, waiting 1, decided 3, go 1, go with conditions 1, hold 1, stop 0, fast lane 1, withdrawn 0, median 4 days (2, 4, 4), average 3.3
  await expect(gateB.getByRole("cell")).toHaveText(["4", "1", "3", "1", "1", "1", "0", "1", "0", "4", "3.3", /^\d+$/]);
  await expect(table.getByRole("row", { name: /Gate A: Discover to Define/ }).getByRole("cell").nth(6)).toHaveText("1"); // one Stop
  await expect(page.getByText(/2 initiatives passed Gate B, 2 started building\. Median 9\.5 days/)).toBeVisible();
  await expect(page.getByText("Nothing is waiting to start.")).toBeVisible();
  await expect(page.getByText(/nothing is shown per approver/i)).toBeVisible();
  await expect(page.getByRole("columnheader", { name: /approver|decided by|person/i })).toHaveCount(0);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(axe.violations).toEqual([]);
});

test("Gate history shows who is waiting, with a pace label that never rests on colour, and charts with their tables", async ({ page }) => {
  await open(page, "&report=gates");
  await expect(page.locator('[data-kpi="waiting"] .rp-kpi-n')).toHaveText("1");
  const panel = page.locator('section[aria-label="Waiting for a decision"]');
  await expect(panel.locator(".gh-row")).toHaveCount(1);
  await expect(panel.locator(".gh-pill")).toHaveText(/Not enough history|Within usual time|Longer than usual|Needs attention/);
  for (const name of ["gate-outcomes", "gate-funnel", "gate-spread"]) await expect(page.locator(`[data-chart="${name}"]`)).toBeVisible();
  await expect(page.getByText(/nothing is shown per approver/i)).toBeVisible();
});

test.describe("exports (issue #622)", () => {
  test("every chart has its own Export PNG: a stacked bar chart and a drawn chart each download a picture named after the chart", async ({ page }) => {
    await open(page);
    const stacked = page.locator('section[aria-label="Initiatives by Team and Phase"]');
    const [d1] = await Promise.all([page.waitForEvent("download"), stacked.getByRole("button", { name: /Export Initiatives by Team and Phase as PNG/ }).click()]);
    expect(d1.suggestedFilename()).toMatch(/^initiatives-by-team-and-phase-\d{4}-\d{2}-\d{2}\.png$/);
    const impact = page.locator('section[aria-label="Impact and Effort"]');
    const [d2] = await Promise.all([page.waitForEvent("download"), impact.getByRole("button", { name: /Export .* as PNG/ }).click()]);
    expect(d2.suggestedFilename()).toMatch(/^impact-and-effort-\d{4}-\d{2}-\d{2}\.png$/);
  });

  test("Export PDF opens the print window for the whole page, at the print width, and puts the page back afterwards", async ({ page }) => {
    await open(page);
    await page.evaluate(() => { (window as unknown as { __printed: unknown[] }).__printed = []; window.print = () => { (window as unknown as { __printed: unknown[] }).__printed.push({ narrow: document.querySelector(".reports")!.classList.contains("rp-printing"), title: document.title }); window.dispatchEvent(new Event("afterprint")); }; });
    await page.getByRole("button", { name: "Export PDF" }).click();
    await page.waitForFunction(() => (window as unknown as { __printed: unknown[] }).__printed.length === 1);
    const printed = await page.evaluate(() => (window as unknown as { __printed: { narrow: boolean; title: string }[] }).__printed[0]!);
    expect(printed.narrow).toBe(true);
    expect(printed.title).toMatch(/^Product Velocity - Reports - Overview - \d{4}-\d{2}-\d{2}$/);
    await expect(page.locator(".reports")).not.toHaveClass(/rp-printing/);
  });

  test("the printed page hides the navigation and the filter bar, and says the report and the filters in words", async ({ page }) => {
    await open(page);
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".topbar")).toBeHidden();
    await expect(page.locator(".rp-toolbar")).toBeHidden();
    await expect(page.locator(".rp-export").first()).toBeHidden();
    await expect(page.locator(".rp-print-head")).toContainText("Reports · Overview");
  });
});
