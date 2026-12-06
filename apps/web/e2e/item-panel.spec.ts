import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// the panel hides fields with no value by default (issue #794); most tests fill fields in, so they start with them shown. The "hide empty" tests pass `hideEmpty: true`.
const open = async (page: Page, query = "n=40", opts: { hideEmpty?: boolean } = {}) => {
  await page.addInitScript((hide) => { window.localStorage.setItem("pv.panel.hideEmpty", String(hide)); window.localStorage.removeItem("pv.panel.pins"); }, opts.hideEmpty === true);
  await page.goto(`/dev/grid?${query}`);
  await page.waitForSelector(".ag-row");
  await page.waitForFunction(() => (window as unknown as { __pv?: unknown }).__pv !== undefined);
};
const cell = (page: Page, id: string, col: string) => page.locator(`.ag-row[row-id="${id}"] [col-id="${col}"]`);
const panel = (page: Page) => page.getByTestId("item-panel");
const title = (page: Page) => panel(page).getByRole("textbox", { name: "Initiative Name" }); // the name is edited in the top bar (issue #794)
const groupBox = (page: Page) => panel(page).getByRole("combobox", { name: "Initiative Group" });
const settle = (page: Page) => page.waitForFunction(() => (window as unknown as { __pv: { controller: { status: { pending: number } } } }).__pv.controller.status.pending === 0);
const field = (page: Page, key: string) => panel(page).locator(`[data-field="${key}"]`);
const reveal = async (page: Page, group: string) => { // sections beyond the first few start closed
  const d = panel(page).locator("details.ip-section", { has: page.getByRole("heading", { name: group, exact: true }) });
  if (!(await d.evaluate((el) => (el as HTMLDetailsElement).open))) await d.locator("summary").click();
};
const row = (page: Page, id: string) => page.evaluate((i) => (window as unknown as { __pv: { controller: { row: (id: string) => Record<string, unknown> } } }).__pv.controller.row(i), id);

test.describe("opening, closing and moving", () => {
  test("clicking the code opens the panel beside the grid; Esc closes it; clicking a name only selects the cell", async ({ page }) => {
    await open(page);
    await expect(panel(page)).toHaveCount(0);
    await cell(page, "item-3", "initiative_name").click();
    await expect(panel(page)).toHaveCount(0); // the name stays a cell to select and edit
    await cell(page, "item-3", "item_code").click();
    await expect(title(page)).toHaveValue("Initiative number 3 with a reasonably long title");
    expect(page.url()).toContain("item=R-03");
    await expect(page.getByTestId("grid")).toBeVisible(); // the grid is still there beside it
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    expect(page.url()).not.toContain("item=");
    await cell(page, "item-5", "item_code").click();
    await expect(title(page)).toHaveValue(/Initiative number 5/);
    // an edit of a name in the grid still works while the panel is open
    await cell(page, "item-6", "initiative_name").click();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Renamed from the grid");
    await page.keyboard.press("Enter");
    await expect(cell(page, "item-6", "initiative_name")).toHaveText("Renamed from the grid");
  });

  test("Space on the focused row opens it, J and K move without closing, the grid follows", async ({ page }) => {
    await open(page);
    await cell(page, "item-2", "stack_rank").click();
    await page.keyboard.press("Space");
    await expect(title(page)).toHaveValue(/Initiative number 2/);
    await page.keyboard.press("j");
    await expect(title(page)).toHaveValue(/Initiative number 3/);
    await page.keyboard.press("j");
    await page.keyboard.press("k");
    await expect(title(page)).toHaveValue(/Initiative number 3/);
    await expect(panel(page).locator(".ip-pos")).toHaveText("3 of 40");
    expect(page.url()).toContain("item=R-03");
    await expect(page.locator(".ag-row-focus, .ag-cell-focus").first()).toBeVisible();
    for (let i = 0; i < 3; i++) await page.keyboard.press("k"); // stops at the first item
    await expect(title(page)).toHaveValue(/Initiative number 1/);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  });

  test("J and K follow the current view: filtered rows only", async ({ page }) => {
    await open(page, "n=40&scope=scope-b"); // Customer-facing work: project p3 only
    const first = await page.evaluate(() => (window as unknown as { __pv: { controller: { rows: { id: string; home_project: string }[] } } }).__pv.controller.rows.filter((r) => r.home_project === "p3").slice(0, 2).map((r) => r.id));
    await cell(page, first[0]!, "item_code").click();
    await expect(page).toHaveURL(new RegExp(`item=R-${first[0]!.replace("item-", "").padStart(2, "0")}`));
    await page.keyboard.press("j");
    await expect(page).toHaveURL(new RegExp(`item=R-${first[1]!.replace("item-", "").padStart(2, "0")}`));
  });

  test("the name and the group are edited in the top bar, and no longer repeated in the sections", async ({ page }) => {
    await open(page, "n=40&item=R-02");
    await expect(field(page, "initiative_name")).toHaveCount(0);
    await expect(field(page, "theme")).toHaveCount(0);
    await title(page).fill("Renamed in the header");
    await title(page).press("Enter");
    await settle(page);
    expect((await row(page, "item-2")).initiative_name).toBe("Renamed in the header");
    await groupBox(page).fill("Billing");
    await groupBox(page).press("Enter");
    await settle(page);
    expect((await row(page, "item-2")).theme).toBe("Billing");
    await expect(panel(page).locator(".ip-rank")).toContainText("globally");
    await title(page).fill("");
    await title(page).press("Enter");
    await expect(panel(page).locator(".ip-head").getByRole("alert")).toContainText("needs a name");
  });

  test("typing J or K in a field does not move; the panel opens from a shared address", async ({ page }) => {
    await open(page, "n=40&item=R-07");
    await expect(title(page)).toHaveValue(/Initiative number 7/);
    await reveal(page, "What");
    const name = title(page);
    await name.click();
    await page.keyboard.press("j");
    await expect(title(page)).toHaveValue(/Initiative number 7/);
    await page.keyboard.press("Escape"); // cancels the edit, does not close
    await expect(panel(page)).toHaveCount(1);
  });
});

test.describe("fields", () => {
  test("fields are grouped like the dictionary; locked, calculated and later-phase fields say why or when", async ({ page }) => {
    await open(page, "n=40&item=R-04");
    const groups = await panel(page).locator("details.ip-section > summary h3").allTextContents();
    // every group is there once; the order follows the phase (What comes first in Build and Test)
    expect([...groups].sort()).toEqual([...new Set(groups)].sort());
    for (const g of ["What", "Who", "Why", "Decision", "When", "Delivery", "Outcomes"]) expect(groups).toContain(g);
    await reveal(page, "Delivery");
    await expect(field(page, "status")).toContainText("From GitHub");
    await expect(field(page, "status").locator(".pf-info")).toHaveAttribute("data-tip", /Change it on the GitHub issue/); // help texts are tooltips
    await reveal(page, "Why");
    await expect(field(page, "value_weighted")).toContainText("Calculated");
    await expect(field(page, "value_weighted").locator(".pf-info")).toHaveAttribute("data-tip", /calculated from other fields/);
    await reveal(page, "Outcomes");
    await expect(field(page, "outcome_verdict")).toContainText("Arrives in phase 7");
    // every dictionary field is in the Overview except the ones that have a better place (issues #325, #794). The count follows the dictionary
    // (docs/reference/item-fields.csv) instead of a number written here, so adding a field does not break this test; a field the panel shows in two places counts once.
    const dictionary = readFileSync("../../docs/reference/item-fields.csv", "utf8").trim().split(/\r?\n/).length - 1;
    await expect.poll(async () => new Set(await panel(page).locator("[data-field]").evaluateAll((e) => e.map((x) => x.getAttribute("data-field")))).size).toBe(dictionary - 12); // not repeated here: Screenshots, Artifacts, Documents and the Ready for Build fields (Spec tab), the issue counts, Planned Scope and Tracker Ownership (Jira and GitHub tabs), the name and the group (top bar)
  });

  test("a value typed in the panel appears in the grid at once, and Ctrl+Z undoes it", async ({ page }) => {
    await open(page, "n=40&item=R-02&view=All columns&cols=all"); // every column rendered: the panel narrows the grid
    await reveal(page, "Why");
    const before = Date.now();
    await field(page, "moscow").getByRole("combobox").selectOption("Must");
    await expect(cell(page, "item-2", "moscow")).toHaveText("MoSCoW Must");
    expect(Date.now() - before).toBeLessThan(1500); // optimistic: the grid does not wait for the save
    await settle(page);
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect(cell(page, "item-2", "moscow")).not.toHaveText("MoSCoW Must");
  });

  test("an edit in the panel registers in the grid, panel and status strip in under 200 ms (optimistic), measured over 12 edits", async ({ page }) => {
    await open(page, "n=200&item=R-02");
    await reveal(page, "Why");
    const times = await page.evaluate(async () => {
      const sel = document.querySelector('[data-field="moscow"] select') as HTMLSelectElement;
      const set = (Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value") as PropertyDescriptor).set!;
      const out: number[] = [];
      for (const v of ["Must", "Should", "Could", "Won't", "Must", "Should", "Could", "Won't", "Must", "Should", "Could", "Won't"]) {
        const t0 = performance.now();
        set.call(sel, v);
        sel.dispatchEvent(new Event("change", { bubbles: true }));
        for (let i = 0; i < 50; i++) {
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          // the status strip names the change as soon as the grid and the panel have been painted
          if (document.querySelector(".pvbar")?.textContent?.includes(`MoSCoW: `) && document.querySelector(".pvbar")?.textContent?.includes(`to ${v}`)) break;
        }
        out.push(performance.now() - t0);
      }
      return out;
    });
    const sorted = [...times].sort((a, b) => a - b);
    console.log(`panel edit latency: median ${Math.round(sorted[6]!)} ms, max ${Math.round(sorted[11]!)} ms`);
    expect(sorted[10]!).toBeLessThan(200);
  });

  test("text, currency and dates are checked with the same rules as the grid, and say what is wrong", async ({ page }) => {
    await open(page, "n=40&item=R-02");
    await reveal(page, "Why");
    const value = field(page, "value_12m").getByRole("textbox");
    await value.fill("1.2m");
    await value.press("Enter");
    await settle(page);
    expect((await row(page, "item-2")).value_12m).toBe(1200000);
    await value.fill("lots");
    await value.press("Enter");
    await expect(field(page, "value_12m").getByRole("alert")).toBeVisible();
    await reveal(page, "When");
    const start = field(page, "start_date").getByRole("textbox");
    await start.fill("31 mar");
    await start.press("Enter");
    await settle(page);
    expect(String((await row(page, "item-2")).start_date)).toMatch(/-03-31$/);
    await reveal(page, "What");
    const name = title(page);
    await name.fill("");
    await name.press("Enter");
    await expect(panel(page).locator(".ip-head").getByRole("alert")).toContainText("needs a name");
  });

  test("Initiative Group is an open list in the panel: a new name is created, with a look-alike hint", async ({ page }) => {
    await open(page, "n=40&item=R-02");
    await reveal(page, "What");
    const g = groupBox(page);
    await g.fill("On-boarding");
    await expect(panel(page).getByRole("status")).toContainText("Looks like “Onboarding”");
    await g.fill("Billing");
    await expect(panel(page).getByRole("status")).toContainText("is a new group");
    await g.press("Enter");
    await settle(page);
    expect((await row(page, "item-2")).theme).toBe("Billing");
    await g.fill("retention");
    await g.press("Enter");
    await settle(page);
    expect((await row(page, "item-2")).theme).toBe("Retention");
  });

  test("the rank is shown both ways and typing a number moves the item", async ({ page }) => {
    await open(page, "n=40&item=R-05");
    await expect(panel(page).locator(".ip-rank")).toContainText("#5 globally · #1 in");
    await reveal(page, "What");
    const rank = field(page, "stack_rank").getByRole("textbox");
    await rank.fill("2");
    await rank.press("Enter");
    await settle(page);
    await expect(panel(page).locator(".ip-rank")).toContainText("#2 globally");
  });

  test("Health has Mark reviewed, and a place for the suggestion that arrives later", async ({ page }) => {
    await open(page, "n=40&item=R-02");
    await expect(panel(page).locator('.ip-quick-grid [data-field="health"]')).toBeVisible(); // Health is the first field of Quick edit
    await expect(panel(page).getByRole("region", { name: "Review" })).toBeVisible();
    await expect(panel(page).getByText("Not reviewed yet")).toBeVisible();
    await panel(page).getByRole("button", { name: "Mark reviewed" }).click();
    await expect(panel(page).getByText(/Last reviewed/)).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "Mark reviewed" })).toBeDisabled();
    await expect(panel(page).getByText("Suggested health")).toHaveCount(0);
  });
});

test.describe("list fields", () => {
  test("tags: add by typing, remove with ×, one undo step each", async ({ page }) => {
    await open(page, "n=40&item=R-01&cols=all&view=All columns");
    await reveal(page, "What");
    const tags = field(page, "tags");
    await expect(tags).toContainText("priority");
    await tags.getByLabel("Add to Tags").fill("urgent");
    await tags.getByLabel("Add to Tags").press("Enter");
    await expect(tags).toContainText("urgent");
    await settle(page);
    await expect(cell(page, "item-1", "tags")).toContainText("urgent");
    await tags.getByRole("button", { name: "Remove tag priority" }).click();
    await expect(tags).not.toContainText("priority");
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect(tags).toContainText("priority");
    await settle(page);
  });

  test("links need an http address; related initiatives by code; teams by checkbox; effort by skill", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await panel(page).getByRole("tab", { name: "Spec" }).click();
    const links = panel(page).locator(".pf-links");
    await expect(links.getByRole("link", { name: "PRD" })).toHaveAttribute("href", "https://example.test/prd");
    await panel(page).getByRole("button", { name: "Add ▾" }).click();
    await panel(page).getByRole("menuitem", { name: "Add a link" }).click();
    await links.getByLabel("Link address").fill("not a link");
    await links.getByRole("button", { name: "Add link" }).click();
    await expect(panel(page).getByRole("alert")).toContainText("http");
    await links.getByLabel("Link name (optional)").fill("Design");
    await links.getByLabel("Link address").fill("https://example.test/design");
    await links.getByRole("button", { name: "Add link" }).click();
    await expect(links.getByRole("link", { name: "Design" })).toBeVisible();
    // one switch per link, in words
    await expect(links.getByRole("button", { name: /Goes in with the issue\..*Click to keep Design only in Product Velocity/ })).toBeVisible();
    await links.getByRole("button", { name: /Click to keep Design only/ }).click();
    await expect(links.getByRole("button", { name: /Not in the GitHub issue\..*Click to include Design/ })).toBeVisible();
    await panel(page).getByRole("tab", { name: "Overview" }).click();
    await reveal(page, "Why");
    const rel = field(page, "related_to");
    await rel.getByLabel("Related initiative (code)").fill("R-09");
    await rel.getByLabel("Related initiative (code)").press("Enter");
    await expect(rel).toContainText("R-09 Initiative number 9");
    await rel.getByLabel("Related initiative (code)").fill("R-99");
    await rel.getByLabel("Related initiative (code)").press("Enter");
    await expect(rel.getByRole("alert")).toContainText("No initiative matches");
    const teams = field(page, "contributing_teams");
    await teams.getByLabel("Mobile").check();
    await settle(page);
    expect((await page.evaluate(() => (window as unknown as { __pv: { controller: { relatedOf: (id: string) => { contributing_teams: string[] } } } }).__pv.controller.relatedOf("item-1").contributing_teams))).toEqual(["t2"]);
    const skills = field(page, "effort_by_skill");
    await skills.getByLabel("Skill", { exact: true }).fill("backend");
    await skills.getByLabel("Person-weeks for the new skill").fill("4");
    await skills.getByRole("button", { name: "Add skill" }).click();
    await expect(skills).toContainText("backend");
    await settle(page);
    expect(((await row(page, "item-1")).effort_by_skill as Record<string, number>).backend).toBe(4);
  });

  test("a list that fails to save goes back and the strip says why", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await reveal(page, "What");
    await page.evaluate(() => { (window as unknown as { __pv: { source: { failRelated: string } } }).__pv.source.failRelated = "no permission"; });
    const tags = field(page, "tags");
    await tags.getByLabel("Add to Tags").fill("nope");
    await tags.getByLabel("Add to Tags").press("Enter");
    await expect(page.locator(".pvbar")).toContainText("no permission");
    await expect(tags).not.toContainText("nope");
  });

  test("files and links are not on the Overview tab; they are on the Spec tab (details in files.spec.ts)", async ({ page }) => {
    await page.route("**/api/files?**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ files: [] }) }));
    await open(page, "n=40&item=R-01");
    await reveal(page, "What");
    await expect(field(page, "screenshots")).toHaveCount(0);
    await expect(field(page, "artifacts")).toHaveCount(0);
    await panel(page).getByRole("tab", { name: "Spec" }).click();
    await expect(panel(page)).toContainText("No files yet.");
    await expect(panel(page).getByRole("button", { name: "Add ▾" })).toBeVisible();
  });
});

test.describe("tabs", () => {
  test("Spec (documents), GitHub and Alignment are honest empty states; an unlinked initiative says so on the GitHub tab", async ({ page }) => {
    await open(page, "n=40&item=R-04");
    await panel(page).getByRole("tab", { name: "Spec" }).click();
    await expect(panel(page)).toContainText("Each entry goes into the GitHub issue description as a link");
    await panel(page).getByRole("tab", { name: "GitHub" }).click();
    await expect(panel(page)).toContainText("No GitHub issue is linked to this initiative yet");
    await panel(page).getByRole("tab", { name: "Alignment" }).click();
    await expect(panel(page)).toContainText("No alignment result to show yet"); // no closed alignment session includes this initiative (issue #393)
  });

  test("the GitHub tab lists epics with their tasks, and marking the breakdown complete freezes the planned scope", async ({ page }) => {
    await open(page, "n=40&item=R-01&gh=1");
    await panel(page).getByRole("tab", { name: "GitHub" }).click();
    await expect(panel(page).getByRole("columnheader")).toHaveText(["Issue", "Title", "State", "Assignee", "Created by"]);
    await expect(panel(page)).toContainText("Breakdown: Awaiting engineering");
    await expect(panel(page)).toContainText("1 of 3 tasks closed (provisional until the breakdown is complete)");
    await expect(panel(page).getByRole("row", { name: /Parse the file/ })).toContainText("Closed (completed)");
    await expect(panel(page).getByRole("row", { name: /Export flow/ })).toContainText("Claude");
    await expect(panel(page)).toContainText("1 of 2 closed");
    await panel(page).getByRole("button", { name: "Mark breakdown complete" }).click();
    await expect(panel(page)).toContainText("Planned scope 3");
    await expect(panel(page).getByRole("button", { name: "Mark breakdown complete" })).toHaveCount(0);
  });

  test("the GitHub tab says who owns the initiative; it can be made read only and back, with nothing sent to GitHub", async ({ page }) => {
    await open(page, "n=40&item=R-01&gh=1");
    await panel(page).getByRole("tab", { name: "GitHub" }).click();
    await expect(panel(page)).toContainText("Product Velocity owns what this initiative is");
    await panel(page).getByRole("button", { name: "Make read only" }).click();
    await expect(panel(page).getByRole("status").filter({ hasText: "read only again" })).toContainText("Nothing is sent to GitHub");
    await expect(panel(page)).toContainText("Read only. This initiative follows the issue");
    await panel(page).getByRole("button", { name: "Take ownership" }).click();
    await expect(panel(page).getByRole("status").filter({ hasText: "now owns this initiative" })).toContainText("Nothing was written to GitHub");
    await panel(page).getByRole("button", { name: "Undo" }).click();
    await expect(panel(page)).toContainText("Read only. This initiative follows the issue");
    await expect(panel(page).getByRole("button", { name: "Take ownership" })).toBeVisible();
  });

  test("the tabs work with the arrow keys", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await panel(page).getByRole("tab", { name: "Overview" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(panel(page).getByRole("tab", { name: "Spec" })).toHaveAttribute("aria-selected", "true");
  });

  test("Activity lists changes with who and where from, and undoes your own change", async ({ page }) => {
    await open(page, "n=40&item=R-02&view=All columns&cols=all");
    await reveal(page, "Why");
    await field(page, "moscow").getByRole("combobox").selectOption("Must");
    await settle(page);
    await field(page, "tags").getByLabel("Add to Tags").fill("urgent").catch(() => {});
    await panel(page).getByRole("tab", { name: "Activity" }).click();
    const log = panel(page).locator(".ip-log");
    await expect(log).toContainText("MoSCoW");
    await expect(log).toContainText("changed from Should to Must");
    await expect(log).toContainText("ana@example.test · UI");
    await log.getByRole("button", { name: "Undo the change to MoSCoW" }).click();
    await settle(page);
    await expect(cell(page, "item-2", "moscow")).not.toHaveText("MoSCoW Must");
    await expect(panel(page)).toContainText("Put MoSCoW back to Should");
  });

  test("Activity shows added and removed list entries, and offers no Undo for someone else's change", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await reveal(page, "What");
    await field(page, "tags").getByLabel("Add to Tags").fill("urgent");
    await field(page, "tags").getByLabel("Add to Tags").press("Enter");
    await settle(page);
    await page.evaluate(() => { (window as unknown as { __pv: { source: { actorId: string } } }).__pv.source.actorId = "u2"; });
    await field(page, "tags").getByRole("button", { name: "Remove tag urgent" }).click();
    await settle(page);
    await panel(page).getByRole("tab", { name: "Activity" }).click();
    const log = panel(page).locator(".ip-log");
    await expect(log).toContainText("Tags added urgent");
    await expect(log).toContainText("Tags removed urgent");
    await expect(log.getByRole("button", { name: /Undo/ })).toHaveCount(0); // tag changes are undone with Undo in the strip
  });

  test("Activity is grouped by day and can be filtered by source and by person (issue #794)", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await reveal(page, "What");
    await field(page, "tags").getByLabel("Add to Tags").fill("urgent");
    await field(page, "tags").getByLabel("Add to Tags").press("Enter");
    await settle(page);
    await page.evaluate(() => { (window as unknown as { __pv: { source: { actorId: string } } }).__pv.source.actorId = "u2"; });
    await field(page, "tags").getByRole("button", { name: "Remove tag urgent" }).click();
    await settle(page);
    await panel(page).getByRole("tab", { name: "Activity" }).click();
    await expect(panel(page).locator("details.ip-section > summary h3").first()).toHaveText("Today"); // a day is a section, open
    const log = panel(page).locator(".ip-log");
    await expect(log).toContainText("Tags added urgent");
    await expect(log).toContainText("Tags removed urgent");
    // the source chips are made from what is in the log
    await expect(panel(page).getByRole("group", { name: "Where the change came from" }).getByRole("button", { name: "UI" })).toBeVisible();
    // one person: only their change stays
    await panel(page).getByLabel("Who made the change").selectOption({ label: "ana@example.test" });
    await expect(log).toContainText("Tags added urgent");
    await expect(log).not.toContainText("Tags removed urgent");
    await panel(page).getByLabel("Who made the change").selectOption({ label: "Everyone" });
    await expect(log).toContainText("Tags removed urgent");
  });
});

test.describe("Activity clarity (issue #794)", () => {
  test("a sync's change reads first with status pills, and the system's own fields fold away", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await page.evaluate(() => {
      const src = (window as unknown as { __pv: { source: { activity: Record<string, unknown>[] } } }).__pv.source;
      const at = new Date().toISOString();
      const row = (id: number, field: string, o: unknown, n: unknown) => ({ id, at, entity: "items", entityId: "item-1", field, old: o, new: n, actorId: null, via: "system" });
      src.activity.unshift(row(9001, "last_synced_at", "2026-11-24T20:56:22Z", at), row(9002, "last_edited_by", "u1", null), row(9003, "status_changed_at", "2026-11-24", "2026-12-05"), row(9004, "status", "In progress", "Done"));
    });
    await panel(page).getByRole("tab", { name: "Activity" }).click();
    const log = panel(page).locator(".ip-log");
    await expect(log).toContainText("Build Status changed from");
    await expect(log.locator(".pill", { hasText: "Done" }).first()).toBeVisible();
    await expect(log.locator(".pill", { hasText: "In progress" }).first()).toBeVisible();
    const more = log.locator("details.ip-burst-more summary");
    await expect(more).toHaveText("+3 system fields");
    await more.click();
    await expect(log).toContainText("Last synced changed from");
    await expect(log).not.toContainText("last_synced_at");
  });
});

test.describe("roles", () => {
  test("view-only roles read everything and can edit nothing", async ({ page }) => {
    await open(page, "n=40&item=R-01&role=viewer");
    await reveal(page, "What");
    await expect(title(page)).toHaveCount(0);
    await expect(panel(page).getByRole("heading", { level: 2 })).toBeVisible();
    await expect(field(page, "tags").getByLabel("Add to Tags")).toHaveCount(0);
    await expect(panel(page).getByRole("button", { name: "Mark reviewed" })).toBeDisabled();
  });
});

test.describe("item page", () => {
  test("has an address of its own, the same panel, and J and K walk through the roadmap", async ({ page }) => {
    await page.goto("/dev/item/R-05");
    await page.waitForFunction(() => (window as unknown as { __pv?: unknown }).__pv !== undefined); // the page is ready for keys
    await expect(title(page)).toHaveValue(/Initiative number 5/);
    await expect(panel(page).getByRole("link", { name: "Back to the roadmap" })).toHaveAttribute("href", "/dev/grid");
    await expect(panel(page).locator(".ip-pos")).toHaveText("5 of 40");
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/\/dev\/item\/R-06/);
    await expect(title(page)).toHaveValue(/Initiative number 6/);
  });
  test("an unknown code is explained", async ({ page }) => {
    await page.goto("/dev/item/R-999");
    await expect(page.getByText("There is no initiative R-999")).toBeVisible();
  });
  test("the peek links to the page", async ({ page }) => {
    await open(page, "n=40&item=R-03");
    await expect(panel(page).getByRole("link", { name: "Open full page" })).toHaveAttribute("href", /\/portfolio\/R-03$/);
  });
});

test.describe("accessibility", () => {
  test("the peek panel and the item page pass the WCAG A/AA check", async ({ page }) => {
    await open(page, "n=40&item=R-01");
    await reveal(page, "What");
    await reveal(page, "Why");
    let r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
    await page.goto("/dev/item/R-01");
    await panel(page).waitFor();
    r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);
  });
});

test.describe("structure of the Overview tab (issue #794)", () => {
  test("Quick edit pins eight fields, Health first; each field has one editor", async ({ page }) => {
    await open(page, "n=40&item=R-04");
    const quick = panel(page).locator(".ip-quick-grid [data-field]");
    await expect(quick).toHaveCount(8);
    await expect(quick.first()).toHaveAttribute("data-field", "health");
    // a pinned field is not repeated in the sections
    const keys = await panel(page).locator(".ip-overview [data-field]").evaluateAll((e) => e.map((x) => x.getAttribute("data-field")));
    expect(keys.length).toBe(new Set(keys).size);
  });

  test("sections start open and close on a click", async ({ page }) => {
    await open(page, "n=40&item=R-04");
    const sections = panel(page).locator("details.ip-section");
    const n = await sections.count();
    expect(n).toBeGreaterThan(10);
    for (let i = 0; i < n; i++) expect(await sections.nth(i).evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
    const why = panel(page).locator("details.ip-section", { has: page.getByRole("heading", { name: "Why", exact: true }) });
    await why.locator("summary").click();
    expect(await why.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  });

  test("empty fields are hidden by default and shown on request; the switch is remembered", async ({ page }) => {
    await open(page, "n=40&item=R-04", { hideEmpty: true });
    const why = panel(page).locator("details.ip-section", { has: page.getByRole("heading", { name: "Why", exact: true }) });
    const before = await why.locator("[data-field]").count();
    await why.getByRole("button", { name: /^Show \d+ empty/ }).click();
    expect(await why.locator("[data-field]").count()).toBeGreaterThan(before);
    await panel(page).getByLabel("Hide empty fields").uncheck();
    expect(await page.evaluate(() => window.localStorage.getItem("pv.panel.hideEmpty"))).toBe("false");
  });

  test("Customize pins changes Quick edit and can go back to the phase default", async ({ page }) => {
    await open(page, "n=40&item=R-04");
    await panel(page).getByRole("button", { name: "Customize pins" }).click();
    const picker = panel(page).getByRole("group", { name: "Choose the pinned fields" });
    await picker.getByLabel("Tags").uncheck();
    await picker.getByLabel("MoSCoW").check();
    await expect(panel(page).locator('.ip-quick-grid [data-field="moscow"]')).toHaveCount(1);
    await expect(panel(page).locator('.ip-quick-grid [data-field="tags"]')).toHaveCount(0);
    await picker.getByRole("button", { name: "Use the phase default again" }).click();
    await expect(panel(page).locator('.ip-quick-grid [data-field="tags"]')).toHaveCount(1);
  });

  test("a search shows every match where it belongs, pinned fields included", async ({ page }) => {
    await open(page, "n=40&item=R-04");
    await panel(page).getByLabel("Search the fields of this initiative").fill("tags");
    await expect(panel(page).locator('[data-field="tags"]')).toHaveCount(1);
    await expect(panel(page).locator(".ip-quick-grid")).toHaveCount(0);
  });
});
