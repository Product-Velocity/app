import { describe, expect, it, vi } from "vitest";
import { combinedSource, combinedTerms, type Tracked } from "./combined-source";
import { MemoryIncomingSource } from "./memory-source";
import { GITHUB_TERMS, JIRA_TERMS, type IncomingIssue } from "./types";

const issue = (id: string, number: number, updatedAt: string): IncomingIssue => ({ id, repo: "PLAT", number, title: id, issueType: null, labels: [], state: "open", parentNumber: null, url: null, pullState: "not_pulled", ignoreReason: null, itemId: null, updatedAt });
const two = () => {
  const gh = new MemoryIncomingSource([issue("g1", 1, "2026-01-01")]);
  const jira = new MemoryIncomingSource([issue("j1", 2, "2026-02-01")]);
  const parts: Tracked[] = [{ tracker: "github", source: gh, terms: GITHUB_TERMS }, { tracker: "jira", source: jira, terms: JIRA_TERMS }];
  return { gh, jira, parts, all: combinedSource(parts) };
};

describe("one list for GitHub and Jira (#808)", () => {
  it("lists both, newest first, each marked with its tracker and written its own way", async () => {
    const { all, parts } = two();
    const r = await all.load();
    expect(r.issues.map((i) => [i.id, i.tracker])).toEqual([["j1", "jira"], ["g1", "github"]]);
    const terms = combinedTerms(parts);
    expect(r.issues.map(terms.ref)).toEqual(["PLAT-2", "#1"]);
    expect(terms.projectFixed).toBe(false);
  });
  it("sends each change back to the tracker the issue came from", async () => {
    const { all, gh, jira } = two();
    await all.load();
    const g = vi.spyOn(gh, "setState");
    const j = vi.spyOn(jira, "pullIn");
    await all.setState(["g1"], "ignored", "x");
    await all.pullIn(["j1"], "p1", "follow");
    expect(g).toHaveBeenCalledWith(["g1"], "ignored", "x");
    expect(j).toHaveBeenCalledWith(["j1"], "p1", "follow");
  });
  it("leaves out a tracker that cannot be read, and fails only when none can", async () => {
    const { all, gh, jira } = two();
    vi.spyOn(gh, "load").mockRejectedValue(new Error("not connected"));
    expect((await all.load()).issues.map((i) => i.id)).toEqual(["j1"]);
    vi.spyOn(jira, "load").mockRejectedValue(new Error("down"));
    await expect(all.load()).rejects.toThrow("not connected");
  });
});
