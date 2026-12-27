import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The window opens from the account menu in the top bar, whose text never wraps; the window's own text must.
for (const [name, viewport] of [["desktop", { width: 1600, height: 900 }], ["short window", { width: 1100, height: 520 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`What's new fits its window and keeps the title and Close in view (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/dev/menu");
    await page.locator("details.account summary").click();
    await page.locator(".version-whats-new-btn").dispatchEvent("click");
    const dialog = page.getByRole("dialog", { name: /What.s new in Product Velocity/ });
    await expect(dialog.locator(".version-entry").first()).toBeVisible();

    const body = dialog.locator(".version-dialog-body");
    for (const el of [dialog, body]) expect(await el.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
    for (const text of await dialog.locator(".version-entry-body").allTextContents()) expect(text).not.toMatch(/^[,;:]/);

    await body.evaluate((n) => n.scrollTo(0, n.scrollHeight));
    expect(await body.evaluate((n) => n.scrollTop)).toBeGreaterThan(0);
    await expect(dialog.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });

    const r = await new AxeBuilder({ page }).include(".version-dialog").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]?.html.slice(0, 120)}`)).toEqual([]);

    await dialog.getByRole("button", { name: "Close" }).click(); // a real click: fails if anything covers the button
    await expect(dialog).toBeHidden();
  });
}
