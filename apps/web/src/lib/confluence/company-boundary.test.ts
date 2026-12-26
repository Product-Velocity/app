import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// CLAUDE.md rule 2, issue #804: a company document (and the Confluence page kept with it) may hold commercial text, such as a customer list. Nothing that
// builds or sends a GitHub or Jira payload reads it.
const lib = join(__dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });

describe("company documents never reach a tracker", () => {
  it("no GitHub or Jira source reads a company document or its Confluence tables", () => {
    const tracker = [...sources(join(lib, "github")), ...sources(join(lib, "../../../../packages/github/src")), ...sources(join(lib, "atlassian"))];
    expect(tracker.length).toBeGreaterThan(20);
    for (const f of tracker) expect(readFileSync(f, "utf8"), f).not.toMatch(/workspace_document|workspace_confluence/);
  });
});
