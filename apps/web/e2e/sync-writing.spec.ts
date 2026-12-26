import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, scenario: string) => {
  await page.goto(`/dev/sync?scenario=${scenario}`);
  await page.getByRole("button", { name: "Open sync" }).click();
  await expect(page.getByRole("button", { name: /^Apply/ })).toBeEnabled();
};
const dialog = (page: Page) => page.getByRole("dialog", { name: /Sync with delivery platforms|Synced with delivery platforms/ });

test.describe("Sync with GitHub: writing progress", () => {
  test("shows Writing x/y and each result as it is written, then Close", async ({ page }) => {
    await open(page, "ok");
    // the counter changes faster than a test can poll, so every text it shows is recorded
    await page.evaluate(() => {
      const seen = new Set<string>();
      (window as unknown as { __seen: Set<string> }).__seen = seen;
      new MutationObserver(() => { for (const el of document.querySelectorAll('[role="status"]')) { const m = /Writing \d\/\d/.exec(el.textContent ?? ""); if (m) seen.add(m[0]); } }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await page.getByRole("button", { name: /^Apply/ }).click();
    await expect(dialog(page).getByRole("heading", { name: "Synced with delivery platforms" })).toBeVisible();
    expect(await page.evaluate(() => [...(window as unknown as { __seen: Set<string> }).__seen])).toEqual(["Writing 0/3", "Writing 1/3", "Writing 2/3"]); // after the last one the list of results takes over
    await expect(dialog(page).locator("[data-result]")).toHaveCount(3); // the results are on the same rows
    await expect(dialog(page).getByText("Updated")).toHaveCount(3);
    await page.screenshot({ path: "test-results/sync-writing-done.png" });
  });

  test("a failed initiative is reported on its own and sent again with Try again; the others are untouched", async ({ page }) => {
    await open(page, "fail");
    await page.getByRole("button", { name: /^Apply/ }).click();
    await expect(dialog(page).getByRole("heading", { name: "Synced with delivery platforms" })).toBeVisible();
    await expect(dialog(page).getByText("Updated")).toHaveCount(2);
    await expect(dialog(page).getByText("GitHub refused the update")).toBeVisible();
    await dialog(page).getByRole("button", { name: "Try again" }).click();
    await expect(dialog(page).getByText("Updated")).toHaveCount(3);
    await expect(dialog(page).getByRole("button", { name: "Try again" })).toHaveCount(0);
  });

  test("when GitHub changed for one, the writing stops there and the rest wait in the preview", async ({ page }) => {
    await open(page, "stale");
    await page.getByRole("button", { name: /^Apply/ }).click();
    await expect(dialog(page).getByText("GitHub changed after you looked")).toBeVisible();
    await expect(dialog(page).getByText(/Already written: R-1/)).toBeVisible();
    await expect(dialog(page).getByRole("list", { name: "Updates going out" }).getByRole("listitem")).toHaveCount(2); // R-2 and R-3 are still open; R-1 is written
    await expect(page.getByTestId("calls")).toHaveText(/^R-1,R-2$/);
    await page.getByRole("button", { name: /^Apply/ }).click();
    await expect(dialog(page).getByRole("heading", { name: "Synced with delivery platforms" })).toBeVisible();
    await expect(dialog(page).getByText("Updated")).toHaveCount(3);
  });

  test("when the connection is lost the rest are reported as not sent", async ({ page }) => {
    await open(page, "lost");
    await page.getByRole("button", { name: /^Apply/ }).click();
    await expect(dialog(page).getByRole("heading", { name: "Synced with delivery platforms" })).toBeVisible();
    await expect(dialog(page).getByText("Not sent: the connection was lost")).toBeVisible();
    await expect(dialog(page).getByText("Updated")).toHaveCount(1);
  });
});

test.describe("Sync with GitHub: new issues first", () => {
  const openNew = async (page: Page, which: string) => {
    await page.goto(`/dev/sync?scenario=ok&new=${which}`);
    await page.getByRole("button", { name: "Open sync" }).click();
  };

  test("with new issues the sync opens on them; pulling one in with ownership, then Continue, leads to the usual preview", async ({ page }) => {
    await openNew(page, "1");
    const dlg = page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" });
    await expect(dlg.getByText(/8 issues that are not an initiative yet/)).toBeVisible();
    await expect(dlg.getByRole("heading", { name: "New issues in GitHub" })).toBeVisible();
    await expect(dlg.getByRole("heading", { name: "Incoming", exact: true })).toHaveCount(0); // no page heading inside the window
    await dlg.getByRole("checkbox", { name: /Select #102 / }).check();
    await dlg.getByLabel("Who owns the new initiatives").selectOption({ label: "Product Velocity owns it" });
    await dlg.getByRole("button", { name: /^Pull in 1/ }).click();
    await expect(dlg.getByRole("status").filter({ hasText: "Pulled 1 issue" })).toContainText("nothing was written to GitHub");
    await dlg.getByRole("button", { name: "Continue to sync" }).click();
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Apply/ })).toBeEnabled(); // the check ran underneath, so the preview is ready
  });

  test("accessibility: the new issues step has no WCAG A/AA violations", async ({ page }) => {
    await openNew(page, "1");
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" }).getByRole("heading", { name: "New issues in GitHub" })).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.help})`)).toEqual([]);
  });

  test("with nothing new it goes straight to the preview", async ({ page }) => {
    await openNew(page, "0");
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Apply/ })).toBeEnabled();
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" })).toHaveCount(0);
  });

  test("GitHub is read first, once, so the list is current; the step shows after that", async ({ page }) => {
    await openNew(page, "1");
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" }).getByText(/8 issues that are not an initiative yet/)).toBeVisible();
    await expect(page.getByTestId("refreshes")).toHaveText("1");
  });

  test("when GitHub cannot be read the step still shows what it has", async ({ page }) => {
    await openNew(page, "err");
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" }).getByText(/8 issues that are not an initiative yet/)).toBeVisible();
    await expect(page.getByTestId("refreshes")).toHaveText("1");
  });

  test("when GitHub does not answer the step stops waiting after a few seconds", async ({ page }) => {
    await openNew(page, "hang");
    const dlg = page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" });
    await expect(dlg.getByRole("status")).toContainText("Checking GitHub for new issues");
    await expect(dlg.getByText(/8 issues that are not an initiative yet/)).toBeVisible({ timeout: 15_000 });
  });

  test("Cancel leaves the step without writing anything; the layout is the list, then what to do, then the rules", async ({ page }) => {
    await openNew(page, "1");
    const dlg = page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" });
    await expect(dlg.getByRole("heading", { name: "What to do with the selected issues" })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Continue to sync" })).toBeVisible();
    await dlg.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("calls")).toHaveText("");
  });

  test("the step can be left with Escape, and nothing is written", async ({ page }) => {
    await openNew(page, "1");
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("calls")).toHaveText("");
  });

  test("for a Jira project the step is Jira's: keys, the Jira project filter, no rules, each issue into its own linked project", async ({ page }) => {
    await openNew(page, "jira");
    const dlg = page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" });
    await expect(dlg.getByText(/Jira has 3 issues that are not an initiative yet/)).toBeVisible();
    await expect(dlg.getByText("Nothing is written to Jira in this step.")).toBeVisible();
    await expect(dlg.getByRole("heading", { name: "New issues in Jira" })).toBeVisible();
    await expect(dlg.getByRole("link", { name: "PLAT-12" })).toHaveAttribute("href", "https://acme.example/browse/PLAT-12");
    await expect(dlg.getByText("sub-issue of PLAT-12")).toBeVisible();
    await expect(dlg.getByLabel("Jira project")).toBeVisible();
    await expect(dlg.getByText("Each issue goes into the project that is linked to its Jira project.")).toBeVisible();
    await expect(dlg.getByRole("heading", { name: "Rules for future arrivals" })).toHaveCount(0);
    await expect(dlg.getByText(/GitHub/)).toHaveCount(0);
    await dlg.getByRole("checkbox", { name: "Select PLAT-12 Checkout redesign" }).check();
    await dlg.getByRole("button", { name: /^Pull in 1/ }).click();
    await expect(dlg.getByRole("status").filter({ hasText: "Pulled 1 issue into the projects linked to their Jira projects" })).toBeVisible();
    await dlg.getByRole("button", { name: "Continue to sync" }).click();
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms" })).toBeVisible();
  });

  test("accessibility: the Jira step has no WCAG A/AA violations", async ({ page }) => {
    await openNew(page, "jira");
    await expect(page.getByRole("dialog", { name: "Sync with delivery platforms: new issues first" }).getByRole("heading", { name: "New issues in Jira" })).toBeVisible();
    const results = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.help})`)).toEqual([]);
  });
});

test.describe("Sync dialog: Cancel on the first screen", () => {
  test("while the check is still running there is a Cancel button; it closes the window and nothing is written", async ({ page }) => {
    await page.goto("/dev/sync?scenario=slow");
    await page.getByRole("button", { name: "Open sync" }).click();
    await expect(dialog(page).getByText(/Checking GitHub/)).toBeVisible();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByTestId("calls")).toHaveText("");
  });
});


test.describe("Sync with nothing to send (a read-only project)", () => {
  test("Done reloads the grid and the open panels: what was read from the tracker is already saved", async ({ page }) => {
    await page.goto("/dev/sync?scenario=readonly");
    await page.getByRole("button", { name: "Open sync" }).click();
    const done = page.getByRole("button", { name: "Done" });
    await expect(done).toBeVisible();
    await expect(page.getByTestId("reloads")).toHaveText("0");
    await done.click();
    await expect(page.getByTestId("reloads")).toHaveText("1");
  });

  test("Escape after the preview reloads too", async ({ page }) => {
    await page.goto("/dev/sync?scenario=readonly");
    await page.getByRole("button", { name: "Open sync" }).click();
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
    await page.getByRole("button", { name: "Done" }).focus(); // the dialog handles Escape while focus is inside it
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("reloads")).toHaveText("1");
  });
});

test("a new issue is ticked only for an initiative the person picked, and only ticked rows are written (#808)", async ({ page }) => {
  await page.goto("/dev/sync?scenario=create");
  await page.getByRole("button", { name: "Open sync" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: "Send R-1 Initiative 1" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Send R-2 Initiative 2" })).not.toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Send R-3 Initiative 3" })).toBeChecked();
  await dialog.getByRole("checkbox", { name: "Send R-3 Initiative 3" }).uncheck();
  await dialog.getByRole("button", { name: /^Apply/ }).click();
  await expect(dialog.getByText("Left out because they were not ticked: R-2, R-3.")).toBeVisible();
  await expect(page.getByTestId("calls")).toHaveText("R-1");
});

test("every initiative is listed at once by name; rows fill in as the batches come back (#808)", async ({ page }) => {
  await page.goto("/dev/sync?scenario=many");
  await page.getByRole("button", { name: "Open sync" }).click();
  const dialog = page.getByRole("dialog");
  const waiting = dialog.getByRole("list", { name: "Still checking" }).getByRole("listitem");
  // the two batches that are ready show while the third is still being read
  await expect(dialog.getByText("In step (10)")).toBeVisible();
  await expect(waiting).toHaveCount(2);
  await expect(waiting.first()).toContainText("R-10");
  await expect(dialog.getByRole("button", { name: "Checking…" })).toBeDisabled();
  await expect(dialog.getByText("In step (12)")).toBeVisible();
  await expect(waiting).toHaveCount(0);
});
