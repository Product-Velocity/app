import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

type Rec = { saves: { progress: unknown; revision: number }[]; submits: { answers: Record<string, unknown> }[]; failNext: boolean };
const rec = (page: Page) => page.evaluate(() => (window as unknown as { __ballot: Rec }).__ballot);
const open = async (page: Page, method: string, n = 6) => { await page.goto(`/dev/ballot?method=${method}&n=${n}`); await page.getByRole("heading", { name: "Q1 priorities" }).waitFor(); };

test.describe("participant ballot on a phone (0.24.0 + #756)", () => {
  test("coins: progress lives inside the disabled button until every coin is spent, then flips to Submit my vote", async ({ page }) => {
    await open(page, "coins", 5);
    await expect(page.getByRole("button", { name: "100 of 100 coins left" })).toBeDisabled();
    const more = (n: number) => page.getByRole("button", { name: `More coins for Initiative ${n}` });
    for (let i = 0; i < 6; i++) await more(1).click(); // 30, the maximum
    await expect(page.getByRole("spinbutton", { name: "Coins for Initiative 1" })).toHaveValue("30");
    await expect(more(1)).toBeDisabled();
    for (const n of [2, 3]) for (let i = 0; i < 6; i++) await more(n).click();
    await expect(page.getByRole("button", { name: "10 of 100 coins left" })).toBeDisabled();
    await more(4).click(); await more(4).click();
    const submit = page.getByRole("button", { name: "Submit my vote" });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.getByText("Your vote is saved.")).toBeVisible();
    const r = await rec(page);
    expect(r.submits).toHaveLength(1);
    expect(Object.values(r.submits[0]!.answers.coins as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(100);
  });

  test("a failed submit says so and keeps the answers; pressing again saves it once", async ({ page }) => {
    await open(page, "coins", 4);
    for (const n of [1, 2, 3]) for (let i = 0; i < 6; i++) await page.getByRole("button", { name: `More coins for Initiative ${n}` }).click();
    for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "More coins for Initiative 4" }).click();
    await page.evaluate(() => { (window as unknown as { __ballot: Rec }).__ballot.failNext = true; });
    await page.getByRole("button", { name: "Submit my vote" }).click();
    await expect(page.locator(".ballot .error")).toContainText("could not reach the server");
    await expect(page.getByRole("spinbutton", { name: "Coins for Initiative 1" })).toHaveValue("30");
    await page.getByRole("button", { name: "Submit my vote" }).click();
    await expect(page.getByText("Your vote is saved.")).toBeVisible();
    expect((await rec(page)).submits).toHaveLength(1);
  });

  test("a vote can be changed after it was sent", async ({ page }) => {
    await open(page, "ice", 2);
    await page.getByLabel("impact of Initiative 1").fill("8");
    await page.getByLabel("impact of Initiative 2").fill("3");
    await page.getByRole("button", { name: "Submit my vote" }).click();
    await expect(page.getByText("Your vote is saved.")).toBeVisible();
    await page.getByRole("button", { name: "Change my vote" }).click();
    await expect(page.getByLabel("impact of Initiative 1")).toHaveValue("8");
    await page.getByLabel("impact of Initiative 1").fill("9");
    await page.getByRole("button", { name: "Submit my vote" }).click();
    await expect(page.getByText("Your vote is saved.")).toBeVisible();
    const r = await rec(page);
    expect(r.submits).toHaveLength(2);
    expect((r.submits[1]!.answers.ice as Record<string, { impact: number }>)["item-1"]!.impact).toBe(9);
  });

  test("ICE needs every initiative scored and shows progress inside the button", async ({ page }) => {
    await open(page, "ice", 3);
    await expect(page.getByRole("button", { name: "0 of 3 scored" })).toBeDisabled();
    await page.getByLabel("ease of Initiative 1").fill("7");
    await expect(page.getByRole("button", { name: "1 of 3 scored" })).toBeDisabled();
  });

  test("top 5 with duels: button counts picks, then enables Next: duels, decides ten duels, reviews order, submits", async ({ page }) => {
    await open(page, "top5_duels", 7);
    await expect(page.getByRole("button", { name: "0 of 5 picked" })).toBeDisabled();
    for (let n = 1; n <= 5; n++) await page.getByRole("button", { name: new RegExp(`^Pick\\s*Initiative ${n}$`) }).click();
    await expect(page.getByRole("button", { name: /^Pick\s*Initiative 6$/ })).toBeDisabled();
    const next = page.getByRole("button", { name: "Next: duels" });
    await expect(next).toBeEnabled();
    await next.click();
    for (let d = 1; d <= 10; d++) {
      await expect(page.getByText(`Duel ${d} of 10.`)).toBeVisible();
      await page.getByRole("button", { name: /^This one/ }).first().click();
    }
    await expect(page.getByText("This is your order")).toBeVisible();
    const items = await page.locator("ol.plain-list li").allInnerTexts();
    expect(items).toEqual(["Initiative 1", "Initiative 2", "Initiative 3", "Initiative 4", "Initiative 5"]);
    await page.getByRole("button", { name: "Submit my vote" }).click();
    await expect(page.getByText("Your vote is saved.")).toBeVisible();
    expect((await rec(page)).submits[0]!.answers.ranking).toEqual(["item-1", "item-2", "item-3", "item-4", "item-5"]);
  });

  test("progress is saved after every change, and an older save never replaces a newer one", async ({ page }) => {
    await open(page, "coins", 4);
    await page.getByRole("button", { name: "More coins for Initiative 1" }).click();
    await page.getByRole("button", { name: "More coins for Initiative 1" }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    const r = await rec(page);
    const revs = r.saves.map((s) => s.revision);
    expect(revs).toEqual([...revs].sort((a, b) => a - b));
    expect((r.saves.at(-1)!.progress as { coins: Record<string, number> }).coins["item-1"]).toBe(10);
  });

  test("moscow: progress lives in the disabled button (0 of 3 chosen -> Submit my vote) and sends all choices", async ({ page }) => {
    await open(page, "moscow", 3);
    await expect(page.getByRole("button", { name: "0 of 3 chosen" })).toBeDisabled();
    await page.getByRole("button", { name: /^Must\s*for Initiative 1$/ }).click();
    await expect(page.getByRole("button", { name: "1 of 3 chosen" })).toBeDisabled();
    await page.getByRole("button", { name: /^Should\s*for Initiative 2$/ }).click();
    await expect(page.getByRole("button", { name: "2 of 3 chosen" })).toBeDisabled();
    await expect(page.getByRole("button", { name: /^Must\s*for Initiative 1$/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /^Won't\s*for Initiative 3$/ }).click();
    const submit = page.getByRole("button", { name: "Submit my vote" });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page.getByText("Your vote is saved.")).toBeVisible();
    expect((await rec(page)).submits[0]!.answers).toEqual({ moscow: { "item-1": "must", "item-2": "should", "item-3": "wont" } });
  });

  test("cards show all four pills immediately below the title without a More toggle, and strip duplicate Business Line from Why", async ({ page }) => {
    await open(page, "moscow", 3);
    await expect(page.getByText("More about this initiative")).toHaveCount(0);
    const firstCard = page.locator(".ballot-card").first();
    const pills = await firstCard.locator(".voter-pill").allInnerTexts();
    expect(pills).toEqual(["Direct", "New revenue", "€250,000 (12m)", "Effort: M"]);
    await expect(firstCard).not.toContainText("Direct · Faster publisher activation");
    await expect(firstCard).toContainText("Faster publisher activation");
  });

  test("clicking choices on scrolled-down initiatives keeps scroll position locked without jumping to the top", async ({ page }) => {
    for (const [method, clickFifth] of [
      ["moscow", (p: Page) => p.getByRole("button", { name: /^Should\s*for Initiative 5$/ }).click()],
      ["coins", (p: Page) => p.getByRole("button", { name: "More coins for Initiative 5" }).click()],
      ["top5_duels", (p: Page) => p.getByRole("button", { name: /^Pick\s*Initiative 5$/ }).click()],
    ] as const) {
      await open(page, method, 6);
      const fifth = page.locator(".ballot-card").nth(4);
      await fifth.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => window.scrollY);
      expect(before).toBeGreaterThan(300);
      await clickFifth(page);
      const after = await page.evaluate(() => window.scrollY);
      expect(Math.abs(after - before), `${method} jumped scroll from ${before} to ${after}`).toBeLessThanOrEqual(2);
    }
  });

  test("start-voting screen renders engaging copy, context pills and method guide across all four methods with zero a11y violations", async ({ page }) => {
    for (const method of ["moscow", "coins", "ice", "top5_duels"]) {
      await page.goto(`/dev/ballot?screen=start&method=${method}&n=4`);
      await expect(page.getByText("Shape what comes next")).toBeVisible();
      await expect(page.getByText("4 initiatives", { exact: true })).toBeVisible();
      await expect(page.getByText("How your vote works")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    }
  });
});

for (const [name, viewport] of [["a 360 px phone", { width: 360, height: 740 }], ["a 390 px phone", { width: 390, height: 844 }], ["a tablet", { width: 768, height: 1024 }], ["a desktop", { width: 1280, height: 800 }]] as const) {
  test.describe(`voting screens on ${name}`, () => {
    test.use({ viewport });
    for (const method of ["coins", "ice", "top5_duels", "moscow"]) {
      test(`${method}: no sideways scrolling, no accessibility violations, tap targets and the submit bar stay usable`, async ({ page }) => {
        await open(page, method, 6);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
        // every button and number field is at least 44px high (WCAG 2.2 target size, brand guide)
        const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".voter button, .voter input[type=number]")].filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent?.trim() || e.getAttribute("aria-label") || e.tagName));
        expect(small).toEqual([]);
        // the page uses the voter layout: the 16px reading size, not the 13px app size
        expect(await page.evaluate(() => getComputedStyle(document.querySelector(".voter")!).fontSize)).toBe("16px");
      });
    }
  });
}

// Issues #750 & #756: a company brand on the voting screens shows only the logo when present (text fallback without a logo), checked colours, no Product Velocity branding.
for (const [name, viewport] of [["a 390 px phone", { width: 390, height: 844 }], ["a desktop", { width: 1280, height: 800 }]] as const) {
  test.describe(`a branded vote on ${name}`, () => {
    test.use({ viewport });
    for (const colour of ["0b6e4f", "ffeb3b", "9ca3af", "d00000"]) {
      test(`brand #${colour}: logo without duplicate company text, its colours, no Product Velocity, and still readable`, async ({ page }) => {
        await page.goto(`/dev/ballot?method=moscow&n=3&brand=${colour}&name=Acme+Media&logo=1`);
        await page.getByRole("heading", { name: "Q1 priorities" }).waitFor();
        await expect(page.locator(".voter-logo")).toBeVisible();
        await expect(page.locator(".voter-logo")).toHaveAttribute("alt", "Acme Media");
        await expect(page.locator(".voter-brand-name")).toHaveCount(0);
        expect(await page.locator("body").innerText()).not.toContain("Product Velocity");
        expect(await page.locator(".voter-header").innerHTML()).not.toContain("Product Velocity");
        expect(await page.evaluate(() => getComputedStyle(document.querySelector(".voter")!).getPropertyValue("--brand").trim())).toBe(`#${colour}`);
        await page.getByRole("button", { name: /^Must\s*for Initiative 1$/ }).click();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
      });
    }

    test("falls back to live company text when no logo image is set", async ({ page }) => {
      await page.goto("/dev/ballot?method=moscow&n=3&brand=0b6e4f&name=Acme+Media&logo=0");
      await page.getByRole("heading", { name: "Q1 priorities" }).waitFor();
      await expect(page.locator(".voter-brand-name")).toHaveText("Acme Media");
      await expect(page.locator(".voter-logo")).toHaveCount(0);
    });
  });
}
