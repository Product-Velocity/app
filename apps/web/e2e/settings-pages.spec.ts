import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The five settings pages of issue #833, on the test page /dev/settings (fictional data).
const open = (q: string) => `/dev/settings?page=${q}`;

test("Connect an AI assistant shows one assistant's steps at a time and keeps the rules for admins", async ({ page }) => {
  await page.goto(open("ai"));
  const nav = page.getByRole("navigation", { name: "Connect an AI assistant sections" });
  await expect(nav.getByRole("link")).toHaveText(["Connect", "Your connections", "Workspace rules"]);
  await expect(page.getByRole("textbox", { name: "Connector URL" })).toHaveValue("https://pv.test/mcp");
  await expect(page.getByRole("heading", { name: /^Claude \(/ })).toBeVisible();
  await page.getByRole("button", { name: "ChatGPT", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ChatGPT", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Claude \(/ })).toHaveCount(0);
  await page.goto(open("ai&tab=rules"));
  await expect(page.getByRole("button", { name: "Switch off AI assistants" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Revoke ChatGPT for sam@meridian.test" })).toBeVisible();
  await page.goto(open("ai&role=member&tab=rules"));
  await expect(nav.getByRole("link")).toHaveText(["Connect", "Your connections"]);
  await expect(page.getByRole("button", { name: "Switch off AI assistants" })).toHaveCount(0);
});

test("the company profile reads as text and opens one part at a time", async ({ page }) => {
  await page.goto(open("profile"));
  await expect(page.getByRole("listitem").filter({ hasText: "live matches" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm this profile" })).toBeVisible();
  await page.getByRole("button", { name: "Edit Industry and space" }).click();
  const box = page.getByRole("textbox", { name: "Industry and space" });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("Streaming media for sports fans.");
  // the other parts travel with the save, so none of them is emptied
  await expect(page.locator('input[type="hidden"][name="glossary"]')).toHaveValue("Second screen: a phone used while watching.");
  await expect(page.locator('input[type="hidden"][name="version"]')).toHaveValue("3");
  await expect(page.getByRole("button", { name: "Edit Glossary" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Edit Glossary" })).toBeEnabled();
  await page.goto(open("profile&role=member"));
  await expect(page.getByRole("button", { name: /^(Edit|Add|Confirm)/ })).toHaveCount(0);
});

test("the brand keeps its forms, opened from one line each", async ({ page }) => {
  await page.goto(open("profile&tab=brand"));
  await expect(page.getByLabel("Main colour", { exact: true })).toHaveValue("#113355");
  await expect(page.getByLabel("Replace the PowerPoint file")).toBeHidden();
  await page.getByRole("button", { name: "Change: PowerPoint template" }).click();
  await expect(page.getByLabel("Replace the PowerPoint file")).toBeVisible();
  await page.getByText("Find it on your website or in a file").click();
  await expect(page.getByRole("button", { name: "Read the website" })).toBeVisible();
});

test("Confluence says its state and what it may do in words", async ({ page }) => {
  await page.goto(open("confluence"));
  await expect(page.getByLabel("Confluence status")).toContainText("Connected");
  await expect(page.getByRole("listitem").filter({ hasText: "Create and update pages" }).first()).toContainText("Allowed");
  await expect(page.getByText("write:page:confluence")).toBeHidden();
  await expect(page.getByRole("button", { name: "Test connection" })).toBeEnabled();
  await page.goto(open("confluence&role=member"));
  await expect(page.getByRole("button", { name: /Test|Reconnect|Disconnect/ })).toHaveCount(0);
});

test("documents are a grid with filters, search and a status in the row", async ({ page }) => {
  await page.goto(open("documents"));
  const rows = page.getByRole("table", { name: "Workspace documents" }).locator("tbody tr");
  await expect(rows).toHaveCount(13);
  await page.getByRole("searchbox", { name: "Search documents" }).fill("strategy");
  await expect(rows).toHaveCount(3);
  await page.getByRole("searchbox", { name: "Search documents" }).fill("");
  await page.getByRole("button", { name: "AI drafts 4" }).click();
  await expect(rows).toHaveCount(4);
  await page.getByRole("button", { name: "Accept Vision 1", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("“Vision 1” is accepted.");
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "All 12" }).click();
  await page.getByLabel("Status of Vision 1", { exact: true }).selectOption("in_review");
  await expect(page.getByRole("status")).toContainText("“Vision 1” is in review.");
  // without the Approver permission: no Approve anywhere and no way to change an approved document
  await expect(page.getByRole("button", { name: /^Approve(?!d)/ })).toHaveCount(0);
  await expect(page.getByLabel("Status of North star 3")).toHaveCount(0);
  await expect(page.locator("option", { hasText: "Approved" })).toHaveCount(0);
});

test("an Approver approves in the row or for several, and can take it back", async ({ page }) => {
  await page.goto(open("documents&approver=1"));
  await page.getByRole("button", { name: "Approve Vision 1", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("“Vision 1” is approved.");
  await expect(page.getByLabel("Status of Vision 1", { exact: true })).toHaveValue("approved");
  await expect(page.getByRole("button", { name: "Accept Vision 1", exact: true })).toHaveCount(0); // approving also accepts the AI draft
  await page.getByLabel("Status of Vision 1", { exact: true }).selectOption("in_review");
  await expect(page.getByRole("status")).toContainText("“Vision 1” is in review.");
  await page.getByRole("checkbox", { name: "Select all shown documents" }).check();
  await page.getByRole("region", { name: "Batch actions" }).getByRole("button", { name: "Approve (8)" }).click();
  await expect(page.getByRole("status")).toContainText("8 documents are approved.");
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
});

test("a refused change to a document is put back and explained", async ({ page }) => {
  await page.goto(open("documents"));
  await page.getByLabel("Status of Vision 5").selectOption("draft");
  await expect(page.getByRole("status")).toContainText("We could not save the change.");
  await expect(page.getByLabel("Status of Vision 5")).toHaveValue("in_review");
});

test("several documents change at once, and only the ones the action fits", async ({ page }) => {
  await page.goto(open("documents"));
  await page.getByRole("checkbox", { name: "Select all shown documents" }).check();
  const bar = page.getByRole("region", { name: "Batch actions" });
  await expect(bar).toContainText("12 selected");
  await bar.getByRole("button", { name: "Accept (4)" }).click();
  await expect(page.getByRole("status")).toContainText("4 documents are accepted.");
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^AI drafts/ })).toContainText("0");
});

test("a reader sees the documents without any action", async ({ page }) => {
  await page.goto(open("documents&role=member"));
  const table = page.getByRole("table", { name: "Workspace documents" });
  await expect(table.locator("tbody tr")).toHaveCount(13);
  await expect(table.locator("button, select, input")).toHaveCount(0);
});

test("every settings page uses the whole width", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  for (const q of PAGES) {
    await page.goto(open(q));
    const box = (await page.locator(".settings-page").boundingBox())!;
    expect(box.width, q).toBeGreaterThan(1700);
  }
});

test("Confluence and GitHub have the same connection lines", async ({ page }) => {
  for (const [q, name] of [["confluence", "Confluence"], ["github", "GitHub"]] as const) {
    await page.goto(open(q));
    await expect(page.getByText("Test connection")).toBeVisible();
    await expect(page.getByRole("button", { name: `Disconnect ${name}` })).toBeVisible();
    await page.goto(open(`${q}&role=member`));
    await expect(page.locator(".setting-rows").locator("button, a.btn")).toHaveCount(0);
  }
  await page.goto(open("github&state=installing"));
  await expect(page.getByRole("button", { name: "Confirm with GitHub" })).toBeVisible();
});

test("access settings keep every control", async ({ page }) => {
  await page.goto(open("access"));
  await page.getByRole("button", { name: "Change: Platform default" }).click();
  await expect(page.getByTestId("default-level-select")).toBeVisible();
  await page.getByRole("button", { name: "Change: Robin Support" }).click();
  await expect(page.getByLabel("Access of robin@productvelocity.test")).toHaveValue("read_only");
  await expect(page.getByRole("button", { name: "Remove robin@productvelocity.test as platform admin" })).toBeVisible();
  await page.getByRole("button", { name: "Change: Pat Owner" }).click();
  await expect(page.getByRole("button", { name: "Remove pat@productvelocity.test as platform admin" })).toHaveCount(0);
  await page.goto(open("access&tab=log"));
  await expect(page.getByTestId("config-log")).toContainText("Access of one admin");
});

const PAGES = ["ai", "ai&tab=connections", "ai&tab=rules", "profile", "profile&tab=brand", "confluence", "github", "documents", "access", "access&tab=log"];

test("every page passes the accessibility check", async ({ page }) => {
  for (const q of PAGES) {
    await page.goto(open(q));
    const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.map((v) => `${q}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
  }
});

test("no page scrolls sideways on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const q of PAGES) {
    await page.goto(open(q));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), q).toBeLessThanOrEqual(0);
  }
});
