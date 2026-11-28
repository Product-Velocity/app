import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("session setup uses numbered steps, properly positioned full-width inputs, 4 pill checkboxes without More, and passes axe", async ({ page }) => {
  await page.goto("/dev/alignment-session");

  const steps = page.getByRole("navigation", { name: "Session steps" });
  await expect(steps.getByRole("button", { name: /^1\s*Setup$/ })).toHaveAttribute("aria-current", "step");
  await expect(steps.getByRole("button", { name: /^2\s*Preview/ })).toBeVisible();
  await expect(steps.getByRole("button", { name: /^3\s*People & launch/ })).toBeVisible();

  // No leftover "More" configuration or toggle anywhere
  await expect(page.getByText(/under .More./i)).toHaveCount(0);
  await expect(page.getByText("More about this initiative")).toHaveCount(0);

  // Textarea sits cleanly below its label at full width, and fieldsets draw no browser border boxes
  const groupsLabel = page.locator("label", { hasText: "Groups (one per line" });
  const groupsTextarea = page.getByRole("textbox", { name: /Groups \(one per line/ });
  const lBox = (await groupsLabel.boundingBox())!;
  const tBox = (await groupsTextarea.boundingBox())!;
  expect(tBox.y).toBeGreaterThanOrEqual(lBox.y + lBox.height - 1);
  expect(tBox.width).toBeGreaterThan(250);
  const fieldsetBorders = await page.locator("fieldset").evaluateAll((els) => els.map((el) => getComputedStyle(el).borderTopWidth));
  expect(fieldsetBorders.every((w) => w === "0px")).toBe(true);

  // All 4 pill checkboxes exist and update the preview when saved
  for (const label of ["Business Line", "Business Value Type", "Business Value (12m run-rate)", "Effort"]) {
    await expect(page.getByRole("checkbox", { name: new RegExp(`^${label.replace(/[()]/g, "\\$&")}`) })).toBeChecked();
  }
  await page.getByRole("checkbox", { name: /^Business Value \(12m run-rate\)/ }).uncheck();
  await expect(page.getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  const axeSetup = await new AxeBuilder({ page }).analyze();
  expect(axeSetup.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

  // Step 2: Preview shows updated pills (no €250,000 since Business Value was unticked) and start screen toggle
  await page.getByRole("button", { name: "Next: Preview →" }).click();
  await expect(steps.getByRole("button", { name: /^2\s*Preview/ })).toHaveAttribute("aria-current", "step");
  const preview = page.getByLabel("Participant preview");
  await expect(preview).toContainText("Direct");
  await expect(preview).toContainText("Grow existing revenue");
  await expect(preview).toContainText("Effort: L");
  await expect(preview).not.toContainText("250,000");
  await expect(preview.getByText("More about this initiative")).toHaveCount(0);

  await preview.getByRole("button", { name: "Start screen" }).click();
  await expect(preview).toContainText("Shape what comes next");
  await expect(preview).toContainText("How your vote works");

  const axePreview = await new AxeBuilder({ page }).analyze();
  expect(axePreview.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("#participants opens step 3 directly, and the combined button opens the session and launches the invitation composer", async ({ page }) => {
  await page.goto("/dev/alignment-session#participants");

  const steps = page.getByRole("navigation", { name: "Session steps" });
  await expect(steps.getByRole("button", { name: /^3\s*People & launch/ })).toHaveAttribute("aria-current", "step");

  // Paste people textarea is positioned below its label
  const pasteLabel = page.locator("label", { hasText: "Paste people, one per line" });
  const pasteBox = page.getByRole("textbox", { name: /Paste people, one per line/ });
  const plBox = (await pasteLabel.boundingBox())!;
  const ptBox = (await pasteBox.boundingBox())!;
  expect(ptBox.y).toBeGreaterThanOrEqual(plBox.y + plBox.height - 1);
  expect(ptBox.width).toBeGreaterThan(300);

  // Before adding people, opening comes first
  await expect(page.getByRole("button", { name: "Open the session" })).toBeVisible();

  // Add two participants -> combined "Open session & write invitation (2)…" primary button appears
  await pasteBox.fill("ann@example.test, Ann Rivera\nbob@example.test");
  await page.getByRole("button", { name: "Add people" }).click();
  await expect(page.getByText("Added 2.")).toBeVisible();

  const combined = page.getByRole("button", { name: "Open session & write invitation (2)…" });
  await expect(combined).toBeVisible();
  await combined.click();

  // Lands on Write invitation with the session already Open
  await expect(page.getByRole("heading", { level: 1, name: "Write invitation" })).toBeVisible();
  await expect(page.getByLabel("Mailing status")).toContainText("Session: Open");

  const emailPreview = page.getByLabel("Email preview");
  await expect(emailPreview).toContainText("Alex, help us decide what comes first: Q1 2027 priorities");

  // No-name sample drops leading {{firstname}}, cleanly
  await emailPreview.getByRole("button", { name: "No name on file" }).click();
  await expect(emailPreview).toContainText("Help us decide what comes first: Q1 2027 priorities");

  // Editing subject updates preview live and is preserved when Confirm and send is clicked directly
  await page.getByRole("textbox", { name: "Subject" }).fill("Weigh in on {{session}} this week");
  await expect(emailPreview).toContainText("Weigh in on Q1 2027 priorities this week");

  const axeMail = await new AxeBuilder({ page }).analyze();
  expect(axeMail.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

  await page.getByRole("button", { name: "Confirm and send to 2 people" }).click();
  await expect(page.getByRole("status")).toContainText("2 sent.");
});

test("draft mailing page offers a combined Open session, confirm and send button instead of a dead-end error", async ({ page }) => {
  await page.goto("/dev/alignment-session?screen=mail&state=draft");
  await expect(page.getByLabel("Mailing status")).toContainText("Session: Draft");
  const openAndSend = page.getByRole("button", { name: "Open session, confirm and send to 2 people" });
  await expect(openAndSend).toBeEnabled();
  await openAndSend.click();
  await expect(page.getByLabel("Mailing status")).toContainText("Session: Open");
  await expect(page.getByRole("status")).toContainText("2 sent.");
});
