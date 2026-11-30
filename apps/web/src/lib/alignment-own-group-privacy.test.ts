import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** `ownGroups` holds the result of every group, small ones included (issue #746, slice 4). Only the voter page may read it, and it picks the participant's own group. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

describe("each group's own result stays with that group", () => {
  const root = join(__dirname, "..");
  const readers = sources(root).filter((p) => readFileSync(p, "utf8").search(/\bownGroups\b/) >= 0).map((p) => p.slice(root.length + 1).replace(/\\/g, "/"));

  it("is read only by the scoring step that fills it and the voter page that shows one entry of it", () => {
    expect(readers.sort()).toEqual(["app/a/[token]/page.tsx", "lib/alignment-results.ts"]);
  });

  it("the voter page shows only the entry of the participant's own group, and only when the session switched it on", () => {
    const page = readFileSync(join(root, "app/a/[token]/page.tsx"), "utf8");
    expect(page).toMatch(/s\.show_group_result \? snap\.results\.ownGroups\?\.find\(\(g\) => g\.id === p\.group_id\)/);
    expect(page.match(/ownGroups/g)).toHaveLength(1);
  });

  it("the stored snapshot only gets the list when the session switched it on", () => {
    expect(readFileSync(join(root, "lib/alignment-results.ts"), "utf8")).toContain("ownGroups: s.show_group_result === true");
  });
});
