import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Confluence on the Sync screen (issues #693, #808): documents kept in sync that are ahead of their page are rows of the screen, each with its own preview;
// the screen's one button writes them. The Confluence calls are mocked in the browser; nothing is sent anywhere.
const DOC = { id: "d1", itemId: "i1", code: "R-1", itemName: "Ticketing", title: "PRD", version: 3, publishedVersion: 2, pageTitle: "PRD - Ticketing", pageUrl: "https://acme.atlassian.net/wiki/spaces/X/pages/5", spaceKey: "X", direction: "to_confluence", state: "send", pageVersion: null };

const open = async (page: Page, preview: Record<string, unknown>, doc: Record<string, unknown> = DOC, refresh?: Record<string, unknown>) => {
  const posts: unknown[] = [];
  await page.route("**/api/confluence/to-send**", (r) => r.fulfill({ json: { available: true, documents: [doc] } }));
  await page.route("**/api/documents/d1/confluence", async (r) => {
    const body = r.request().postDataJSON() as { action: string };
    posts.push(body);
    await r.fulfill({ json: body.action === "preview" ? { preview } : body.action === "refresh-preview" ? { refresh } : body.action === "refresh" ? { done: { action: "update", message: "The document was updated from page version 6." } } : { done: { action: "update", page: { url: DOC.pageUrl, version: 4 }, message: "The page was updated." } } });
  });
  await page.goto("/dev/sync?scenario=ok");
  await page.getByRole("button", { name: "Open sync" }).click();
  await expect(page.getByRole("button", { name: /^Apply/ })).toBeEnabled();
  return posts;
};

test.describe("Sync: Confluence pages to update", () => {
  test("the preview loads by itself, the page is ticked, and it is written only after the button", async ({ page }) => {
    const posts = await open(page, { action: "update", why: "newer", title: "PRD - Ticketing", warnings: [], notes: ["The page is replaced."], confirm: "tok1" });
    const section = page.getByRole("dialog");
    await expect(section.getByText("The page holds version 2; the document is at version 3.")).toBeVisible();
    await expect(section.getByText("The page will be updated.")).toBeVisible(); // no click needed
    await expect(page.getByRole("button", { name: "Apply: update 4" })).toBeVisible(); // 3 initiatives and the Confluence page, one button
    const box = section.getByRole("checkbox", { name: /Apply the update for R-1 PRD/ });
    await expect(box).toBeChecked();
    expect(posts).toEqual([{ action: "preview", mode: "sync" }]); // nothing written yet
    await page.screenshot({ path: "test-results/sync-confluence-preview.png" });
    expect((await new AxeBuilder({ page }).include("[role=dialog]").analyze()).violations).toEqual([]);
    await section.getByRole("button", { name: /^Apply:/ }).click();
    await expect(section.getByText("The page was updated.")).toBeVisible();
    expect(posts).toEqual([{ action: "preview", mode: "sync" }, { action: "publish", mode: "sync", confirm: "tok1" }]);
  });

  test("the Sync screen ticks a page like any other update and shows no commercial-text warning (decision 2026-12-26)", async ({ page }) => {
    await open(page, { action: "update", why: "newer", title: "PRD", warnings: [{ kind: "value", what: "the business value" }], notes: [], confirm: "tok3" });
    await expect(page.getByRole("checkbox", { name: /Apply the update for/ })).toBeChecked();
    await expect(page.getByText("This text may be commercial.")).toHaveCount(0);
  });

  test("a page changed in Confluence is not overwritten from here", async ({ page }) => {
    await open(page, { action: "conflict", why: "somebody saved the page", title: "PRD", warnings: [], notes: [], confirm: "tok2" });
    const section = page.getByRole("dialog");
    await expect(section.getByText("The page was changed in Confluence")).toBeVisible();
    await expect(section.getByRole("checkbox", { name: /Apply the update for/ })).toBeDisabled();
  });
});

test.describe("Sync: Confluence pages that changed (to receive, conflict)", () => {
  const RECEIVE = { ...DOC, direction: "both", state: "receive", pageVersion: 6, publishedVersion: 3, version: 3 };
  test("a page that is newer is previewed by itself, and the document changes only after the button", async ({ page }) => {
    const posts = await open(page, {}, RECEIVE, { action: "update", why: "newer", localEdits: false, excerpt: "# PRD\n\nChanged in Confluence.", truncated: false, lost: [], notes: [], confirm: "tokR" });
    const section = page.getByRole("dialog");
    await expect(section.getByText("Confluence → PV")).toBeVisible();
    await expect(section.getByText("The page is at version 6")).toBeVisible();
    await expect(section.getByText("The document will be updated from the page.")).toBeVisible();
    await section.getByText("See the text that comes in").click();
    await expect(section.getByText("Changed in Confluence.")).toBeVisible();
    expect(posts).toEqual([{ action: "refresh-preview", mode: "sync" }]);
    await page.screenshot({ path: "test-results/sync-confluence-receive.png" });
    expect((await new AxeBuilder({ page }).include("[role=dialog]").analyze()).violations).toEqual([]);
    await section.getByRole("button", { name: /^Apply:/ }).click();
    await expect(section.getByText("The document was updated from page version 6.")).toBeVisible();
    expect(posts).toEqual([{ action: "refresh-preview", mode: "sync" }, { action: "refresh", mode: "sync", confirm: "tokR" }]);
  });
  test("a conflict is not settled in the Sync dialog: it points to the document menu and offers nothing to tick", async ({ page }) => {
    await open(page, {}, { ...DOC, direction: "both", state: "conflict", pageVersion: 6 });
    const section = page.getByRole("dialog");
    await expect(section.getByRole("region", { name: "Needs your choice" }).getByText("Conflict", { exact: true })).toBeVisible();
    await expect(section.getByText("Both sides changed, so you choose which to keep.")).toBeVisible();
    await expect(section.getByRole("checkbox", { name: /Apply the update for/ })).toBeDisabled();
  });
});

test.describe("Sync: the check does not start over when the page renders again", () => {
  test("a caller that builds the list of ids anew on every render still gets one check, which completes", async ({ page }) => {
    await page.goto("/dev/sync?scenario=rerender");
    await page.getByRole("button", { name: "Open sync" }).click();
    await expect(page.getByRole("button", { name: /^Apply/ })).toBeEnabled({ timeout: 10_000 });
    await page.waitForTimeout(600); // several more renders of the page
    expect(Number(await page.getByTestId("starts").textContent())).toBe(1); // one check (three initiatives fit in one call), never one per render
  });
});

test.describe("Sync: what was asked of Confluence", () => {
  test("a page to publish and one to import are listed unticked, and created only when ticked and the button is pressed (#808)", async ({ page }) => {
    const posts: { url: string; action: string; confirm?: string }[] = [];
    const requests = [
      { kind: "publish", key: "publish:d9", documentId: "d9", itemId: "i1", code: "R-10", itemName: "Onboarding", title: "PRD", pageTitle: "PRD - R-10 - Onboarding", spaceKey: "PROD", parentUrl: null, mode: "sync" },
      { kind: "import", key: "import:q1", itemId: "i2", code: "R-5", itemName: "Video ads", pageUrl: "https://acme.atlassian.net/wiki/spaces/X/pages/7", docKind: null, mode: "sync", direction: "from_confluence" },
    ];
    await page.route("**/api/confluence/to-send**", (r) => r.fulfill({ json: { available: true, documents: [], requests } }));
    const answer = async (r: import("@playwright/test").Route, title: string) => {
      const body = r.request().postDataJSON() as { action: string; confirm?: string };
      posts.push({ url: new URL(r.request().url()).pathname, action: body.action, ...(body.confirm ? { confirm: body.confirm } : {}) });
      await r.fulfill({ json: body.action === "preview" ? { preview: { action: "create", title, notes: [], excerpt: "Discovery notes", confirm: `tok-${title}` } } : { done: { message: "Done in Confluence." } } });
    };
    await page.route("**/api/documents/d9/confluence", (r) => answer(r, "PRD"));
    await page.route("**/api/documents/import-confluence", (r) => answer(r, "Discovery"));
    await page.goto("/dev/sync?scenario=readonly");
    await page.getByRole("button", { name: "Open sync" }).click();
    const create = page.getByRole("checkbox", { name: "Create the page for R-10 PRD" });
    const bring = page.getByRole("checkbox", { name: "Import the page for R-5" });
    await expect(create).toBeEnabled();
    await expect(bring).toBeEnabled();
    await expect(create).not.toBeChecked();
    await expect(bring).not.toBeChecked();
    expect(posts.map((p) => p.action)).toEqual(["preview", "preview"]);
    await create.check();
    await bring.check();
    await page.getByRole("button", { name: "Apply: add 1 to Product Velocity · create 1 in Confluence" }).dispatchEvent("click");
    await expect(page.getByText("Done in Confluence.")).toHaveCount(2);
    expect(posts.slice(2).map((p) => [p.action, p.confirm]).sort()).toEqual([["import", "tok-Discovery"], ["publish", "tok-PRD"]]);
  });
});
