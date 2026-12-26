import { describe, expect, it } from "vitest";
import { markdownToStorage } from "./confluence";
import { pageContentAtRisk, storageToMarkdown } from "./confluence-import";
import { applyMerge, mergeTexts, mergeWithoutBase } from "./merge";

const table = (...rows: string[]) => [`| Customer | Tier | Search |`, "| --- | --- | --- |", ...rows.map((r) => `| ${r} |`)].join("\n");
const BASE = table("Acme | 1 | Target", "Globex | 2 | ");
const merged = (base: string, ours: string, theirs: string, choose: "ours" | "theirs" = "ours") => {
  const m = mergeTexts(base, ours, theirs);
  if (!m.ok) throw new Error(m.error);
  const out = applyMerge(m.chunks, Object.fromEntries(m.chunks.flatMap((c, i) => (c.kind === "conflict" ? [[i, choose]] : []))));
  if (!out.ok) throw new Error(out.error);
  return { ...m, text: out.markdown.trim() };
};

describe("tables merge by row and cell (issue #805)", () => {
  it("different cells and new rows from both sides are all kept, without a clash", () => {
    const r = merged(BASE, table("Acme | 1 | Live 2026-12-01", "Globex | 2 | ", "Initech | 3 | "), table("Acme | 2 | Target", "Globex | 2 | ", "Umbrella | 1 | Piloting"));
    expect(r.conflicts).toBe(0);
    expect(r.text).toBe(table("Acme | 2 | Live 2026-12-01", "Globex | 2 | ", "Umbrella | 1 | Piloting", "Initech | 3 | "));
  });
  it("the same cell changed on both sides is one conflict, named; the choice applies only to it", () => {
    const ours = table("Acme | 1 | Planned Q1 2027", "Globex | 3 | "), theirs = table("Acme | 1 | Piloting", "Globex | 2 | Target");
    const m = merged(BASE, ours, theirs, "theirs");
    expect(m.conflicts).toBe(1);
    expect(m.chunks.find((c) => c.kind === "conflict")).toMatchObject({ cells: ["Row “Acme”, column “Search”"] });
    expect(m.text).toBe(table("Acme | 1 | Piloting", "Globex | 3 | Target"));
    expect(merged(BASE, ours, theirs, "ours").text).toBe(table("Acme | 1 | Planned Q1 2027", "Globex | 3 | Target"));
  });
  it("a column added on each side is kept; a removed column goes only when the other side did not change it", () => {
    const ours = "| Customer | Tier | Search | Export |\n| --- | --- | --- | --- |\n| Acme | 1 | Target | Live |\n| Globex | 2 |  |  |";
    const theirs = "| Customer | Search | Country |\n| --- | --- | --- |\n| Acme | Target | NL |\n| Globex |  | SE |";
    const r = merged(BASE, ours, theirs);
    expect(r.conflicts).toBe(0);
    expect(r.text.split("\n")[0]).toBe("| Customer | Search | Country | Export |");
    expect(r.text).toContain("| Acme | Target | NL | Live |");
  });
  it("a renamed first-column value is a removed and an added row; with an edit on the other side it is a conflict, so nothing is dropped", () => {
    const renamed = table("Acme Corp | 1 | Target", "Globex | 2 | ");
    expect(merged(BASE, renamed, table("Acme | 1 | Target", "Globex | 3 | ")).text).toBe(table("Acme Corp | 1 | Target", "Globex | 3 | "));
    const m = mergeTexts(BASE, renamed, table("Acme | 1 | Piloting", "Globex | 2 | "));
    expect(m.ok && m.chunks.find((c) => c.kind === "conflict")).toMatchObject({ cells: ["Row “Acme”: removed on one side, changed on the other"] });
  });
  it("rows with the same first-column value are matched in order", () => {
    const base = table("Acme | 1 | a", "Acme | 2 | b");
    expect(merged(base, table("Acme | 1 | a2", "Acme | 2 | b"), table("Acme | 1 | a", "Acme | 2 | b2")).text).toBe(table("Acme | 1 | a2", "Acme | 2 | b2"));
  });
  it("a table beside other changed text still merges by cell, and only one side's change is taken as it is", () => {
    const r = merged(`Intro\n\n${BASE}`, `New intro\n\n${BASE}`, `Intro\n\n${table("Acme | 1 | Piloting", "Globex | 2 | ")}`);
    expect(r.conflicts).toBe(0);
    expect(r.text).toBe(`New intro\n\n${table("Acme | 1 | Piloting", "Globex | 2 | ")}`);
  });
  it("linking two texts with the same table keeps both sides' rows", () => {
    const m = mergeWithoutBase(table("Acme | 1 | Target"), table("Globex | 2 | "));
    if (!m.ok) throw new Error(m.error);
    expect(m.conflicts).toBe(0);
    expect(applyMerge(m.chunks, {})).toEqual({ ok: true, markdown: `${table("Acme | 1 | Target", "Globex | 2 | ")}\n` });
  });
});

describe("what writing a page removes (issue #805)", () => {
  const page = '<ac:layout><ac:layout-section><ac:layout-cell><p><ac:image><ri:attachment ri:filename="a.png"/></ac:image></p><ac:structured-macro ac:name="toc"></ac:structured-macro>' +
    '<table><colgroup><col style="width: 80px;"/></colgroup><tbody><tr><th colspan="2" data-highlight-colour="#ff0000">A</th></tr></tbody></table><p><ac:link><ri:user ri:account-id="x"/></ac:link></p></ac:layout-cell></ac:layout-section></ac:layout>';

  it("is what a round trip through a document really loses", () => {
    const written = markdownToStorage(storageToMarkdown(page).markdown);
    for (const gone of ["ac:image", "toc", "colgroup", "colspan", "data-highlight-colour", "ac:layout", "ri:user"]) expect(written).not.toContain(gone);
  });
  it("is listed before a write", () => {
    expect(pageContentAtRisk(page)).toEqual(["1 image", "1 “toc” macro", "1 page layout section", "1 merged table cell", "table column widths", "colours", "1 mention of a person"]);
    expect(pageContentAtRisk(markdownToStorage("# Title\n\n| a |\n| --- |\n| b |\n\n```js\nx\n```"))).toEqual([]);
  });
});
