import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "ux-v2.css"), "utf8");

describe("ux-v2.css isolation and design rules (issue #762)", () => {
  it("scopes every rule under .shell[data-ux=\"v2\"] (except hiding .scope-emblem in v1) so /v1 and public screens never leak v2 styles", () => {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const headers = [...stripped.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1]!.trim())
      .filter((s) => !s.startsWith("@media"));
    for (const block of headers) {
      for (const sel of block.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (sel === ".scope-emblem") continue;
        expect(sel.startsWith('.shell[data-ux="v2"]'), `unscoped selector: ${sel}`).toBe(true);
      }
    }
  });

  it("keeps the top 3 navigation rows single-line with nowrap and styles colored-dot Build Status, tonal MoSCoW, and multi-depth issue rails", () => {
    expect(css).toContain('.shell[data-ux="v2"] .topbar');
    expect(css).toContain("flex-wrap: nowrap");
    expect(css).toContain('.shell[data-ux="v2"] .lock-cell[data-field="status"] .pill::before');
    expect(css).toContain('.shell[data-ux="v2"] .kc-moscow-must');
    expect(css).toContain('.shell[data-ux="v2"] .issue-trunk');
    expect(css).toContain('.shell[data-ux="v2"] .issue-branch[data-stop-half="true"]');
  });
});
