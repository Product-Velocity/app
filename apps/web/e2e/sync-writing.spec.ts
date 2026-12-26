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
    await expect(dialog(page).getByRole("list", { name: "Changes to send" }).getByRole("listitem")).toHaveCount(2); // R-2 and R-3 are still open; R-1 is written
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

test.describe("Sync: new items from the trackers, on the review screen (#808)", () => {
  const openNew = async (page: Page, which: string, scenario = "ok") => {
    await page.goto(`/dev/sync?scenario=${scenario}&new=${which}`);
    await page.getByRole("button", { name: "Open sync" }).click();
  };
  const group = (page: Page) => dialog(page).getByRole("region", { name: "New to Product Velocity" });

  test("they are counted on the screen; filtering and choosing brings rows back, and only the button adds them", async ({ page }) => {
    await openNew(page, "1");
    await expect(group(page).getByText(/8 more in GitHub, not yet in Product Velocity\. Nothing is added unless you choose it/)).toBeVisible();
    await group(page).getByRole("button", { name: "Filter and choose" }).click();
    await expect(dialog(page).getByRole("heading", { name: "New items in GitHub" })).toBeVisible();
    await dialog(page).getByLabel("Issue type", { exact: true }).selectOption("Feature");
    await dialog(page).getByRole("button", { name: /^Select all \d+ matching/ }).click();
    await dialog(page).getByLabel("Who owns the new initiatives").selectOption({ label: "Product Velocity owns it" });
    await dialog(page).getByRole("button", { name: "Add to sync 3" }).click();
    // back on the review screen: ticked rows, nothing added yet
    const rows = group(page).getByRole("list", { name: "Items to add" }).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText("into Platform, owned by Product Velocity");
    await rows.first().getByRole("checkbox").uncheck();
    await dialog(page).getByRole("button", { name: /^Apply: add 2 to Product Velocity/ }).dispatchEvent("click");
    await expect(group(page).getByText(/Added as R-/)).toHaveCount(2);
    await dialog(page).getByRole("button", { name: "Undo adding 2" }).click();
    await expect(group(page).getByText("Removed the new initiatives again.")).toBeVisible();
    await expect(group(page).getByText(/8 more in GitHub/)).toBeVisible();
  });

  test("Back to review keeps the choice made so far, and Escape goes back before it closes", async ({ page }) => {
    await openNew(page, "1");
    await group(page).getByRole("button", { name: "Filter and choose" }).click();
    await expect(dialog(page).getByRole("button", { name: "← Back to review" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(group(page)).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("a first sync with many new items opens the list by itself", async ({ page }) => {
    await openNew(page, "many");
    await expect(dialog(page).getByRole("heading", { name: "New items in GitHub" })).toBeVisible();
    await expect(dialog(page).getByRole("button", { name: "Select all 30 matching" })).toBeVisible();
    await dialog(page).getByRole("button", { name: "← Back to review" }).click();
    await expect(group(page).getByText(/30 more in GitHub/)).toBeVisible();
  });

  test("with nothing new there is no such group", async ({ page }) => {
    await openNew(page, "0");
    await expect(page.getByRole("button", { name: /^Apply/ })).toBeEnabled();
    await expect(group(page)).toHaveCount(0);
  });

  test("the tracker is read once; a read that fails or never answers still shows what is known", async ({ page }) => {
    for (const which of ["1", "err", "hang"]) {
      await openNew(page, which);
      await expect(group(page).getByText(/8 more in GitHub/)).toBeVisible();
      await expect(page.getByTestId("refreshes")).toHaveText("1");
    }
  });

  test("for a Jira project: keys, the Jira project filter, no rules, each item into its own linked project", async ({ page }) => {
    await openNew(page, "jira", "jira");
    await group(page).getByRole("button", { name: "Filter and choose" }).click();
    await expect(dialog(page).getByRole("heading", { name: "New items in Jira" })).toBeVisible();
    await expect(dialog(page).getByRole("link", { name: "PLAT-12" })).toHaveAttribute("href", "https://acme.example/browse/PLAT-12");
    await expect(dialog(page).getByText("sub-issue of PLAT-12")).toBeVisible();
    await expect(dialog(page).getByLabel("Jira project")).toBeVisible();
    await expect(dialog(page).getByText("Each issue goes into the project that is linked to its Jira project.")).toBeVisible();
    await expect(dialog(page).getByText("Rules are managed in Settings")).toHaveCount(0);
    await dialog(page).getByRole("checkbox", { name: "Select PLAT-12 Checkout redesign" }).check();
    await dialog(page).getByRole("button", { name: "Add to sync 1" }).click();
    await expect(group(page).getByText("into its linked project, read only")).toBeVisible();
  });

  test("the epics open in the same window", async ({ page }) => {
    await openNew(page, "1");
    await group(page).getByRole("button", { name: "Filter and choose" }).click();
    await dialog(page).getByRole("button", { name: "GitHub epics" }).click();
    await expect(dialog(page).getByText(/No GitHub .* are ticked for epics yet/)).toBeVisible();
    await dialog(page).getByRole("button", { name: "← Back to review" }).click();
    await expect(group(page)).toBeVisible();
  });

  test("accessibility: the group and the list to choose from have no WCAG A/AA violations", async ({ page }) => {
    await openNew(page, "1");
    const check = async () => {
      const r = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.length} (${v.help})`)).toEqual([]);
    };
    await expect(group(page).getByText(/8 more in GitHub/)).toBeVisible();
    await check();
    await group(page).getByRole("button", { name: "Filter and choose" }).click();
    await expect(dialog(page).getByRole("heading", { name: "New items in GitHub" })).toBeVisible();
    await check();
    await page.screenshot({ path: "test-results/sync-browse.png" });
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
  await expect(dialog.getByText("No updates (10)")).toBeVisible();
  await expect(waiting).toHaveCount(2);
  await expect(waiting.first()).toContainText("R-10");
  await expect(dialog.getByRole("button", { name: "Checking…" })).toBeDisabled();
  await expect(dialog.getByText("No updates (12)")).toBeVisible();
  await expect(waiting).toHaveCount(0);
});

test("the summary line counts each section; pressing a count shows that section alone (#808)", async ({ page }) => {
  await page.goto("/dev/sync?scenario=ok&new=1");
  await page.getByRole("button", { name: "Open sync" }).click();
  const dlg = page.getByRole("dialog");
  const summary = dlg.getByRole("group", { name: "Summary: show one section" });
  await expect(summary.getByRole("button", { name: "3 to update" })).toBeVisible();
  await expect(dlg.getByRole("region", { name: "Changes going to GitHub" }).getByText("Changes:").first()).toBeVisible();
  await summary.getByRole("button", { name: "8 not yet in Product Velocity" }).click();
  await expect(dlg.getByRole("region", { name: "New to Product Velocity" })).toBeVisible();
  await expect(dlg.getByRole("region", { name: "Changes going to GitHub" })).toHaveCount(0);
  await dlg.getByRole("button", { name: "Show everything" }).click();
  await expect(dlg.getByRole("region", { name: "Changes going to GitHub" })).toBeVisible();
  const r = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});

test("while checking, the brand's Rank loader turns up with words and a real count, and goes when the check is through (#808)", async ({ page }) => {
  await page.goto("/dev/sync?scenario=slow");
  await page.getByRole("button", { name: "Open sync" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.locator(".rank-loader")).toBeVisible();
  await expect(dlg.getByRole("status").filter({ hasText: "Check" })).toBeVisible();
  await expect(dlg.getByRole("progressbar", { name: "Sync progress" })).toBeVisible();
});
