// Three-way merge of one Markdown table by row and by cell (issue #805), so two people can edit the same table, one in Product Velocity and one in Confluence,
// without a clash unless they change the same cell. Rows are matched by their first column and columns by their header; a value that appears twice is matched in
// order. A renamed first-column value is one row removed and one added (and a clash when the other side edited the old row). Pure.

export type Table = { header: string[]; align: string[]; rows: string[][] };
export type TableMerge = { /** The merged table with Product Velocity's value wherever both sides changed the same thing. */ ours: string; /** The same with Confluence's. */ theirs: string; /** What both sides changed, in words; empty when the merge is clean (then ours and theirs are equal). */ clashes: string[] };

const splitRow = (line: string): string[] => {
  const t = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "\\" && t[i + 1] === "|") { cur += "|"; i++; } else if (t[i] === "|") { cells.push(cur.trim()); cur = ""; } else cur += t[i];
  }
  cells.push(cur.trim());
  return cells;
};
const SEPARATOR = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

/** A block that is one pipe table and nothing else, or null. */
export function parseMarkdownTable(block: string): Table | null {
  const lines = block.split("\n").filter((l) => l.trim() !== "");
  if (lines.length < 2 || !lines.every((l) => l.includes("|")) || !SEPARATOR.test(lines[1]!)) return null;
  const header = splitRow(lines[0]!);
  const fit = (r: string[]) => header.map((_, i) => r[i] ?? "");
  return { header, align: fit(splitRow(lines[1]!)), rows: lines.slice(2).map((l) => fit(splitRow(l))) };
}

const norm = (s: string): string => s.replace(/\s+/g, " ").trim().replace(/__(.+?)__/g, "**$1**");
/** What two tables are compared by: the cells, not how the pipes and dashes are written. */
export const tableKey = (t: Table): string => JSON.stringify([t.header.map(norm), t.rows.map((r) => r.map(norm))]);

const ids = (values: string[]): string[] => {
  const seen = new Map<string, number>();
  return values.map((v) => { const k = norm(v).toLowerCase(); const n = seen.get(k) ?? 0; seen.set(k, n + 1); return `${k}#${n}`; });
};
type Indexed = { cols: string[]; rows: string[]; name: Map<string, string>; align: Map<string, string>; cell: (row: string, col: string) => string | undefined };
const index = (t: Table): Indexed => {
  const cols = ids(t.header), rows = ids(t.rows.map((r) => r[0] ?? ""));
  return {
    cols, rows, name: new Map(cols.map((c, i) => [c, t.header[i]!])), align: new Map(cols.map((c, i) => [c, t.align[i] || "---"])),
    cell: (row, col) => { const r = rows.indexOf(row), c = cols.indexOf(col); return r < 0 || c < 0 ? undefined : t.rows[r]![c]!; },
  };
};

/** Ours in its order, then what only theirs has, each after the entry it follows there. */
const union = (ours: string[], theirs: string[]): string[] => {
  const out = [...ours];
  theirs.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = out.length;
    for (let k = i - 1; k >= 0; k--) { const p = out.indexOf(theirs[k]!); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, id);
  });
  return out;
};

export function mergeTables(base: Table, ours: Table, theirs: Table): TableMerge {
  const B = index(base), O = index(ours), T = index(theirs);
  const changed = (x: string | undefined, b: string | undefined) => b !== undefined && x !== undefined && norm(x) !== norm(b);
  // a column removed by one side stays only when the other side changed something in it: nothing written is dropped
  const cols = union(O.cols, T.cols).filter((c) => {
    const inO = O.cols.includes(c), inT = T.cols.includes(c);
    if ((inO && inT) || !B.cols.includes(c)) return true;
    const side = inO ? O : T;
    return side.rows.some((r) => changed(side.cell(r, c), B.cell(r, c)));
  });
  const clashes: string[] = [];
  const left: string[][] = [], right: string[][] = [];
  for (const row of union(O.rows, T.rows)) {
    const inB = B.rows.includes(row), inO = O.rows.includes(row), inT = T.rows.includes(row);
    const label = (s: Indexed) => (s.cell(row, s.cols[0]!) ?? "").trim() || "(empty)";
    if (inO !== inT) {
      const side = inO ? O : T;
      const values = cols.map((c) => side.cell(row, c) ?? "");
      if (!inB) { left.push(values); right.push(values); continue; } // added on one side
      if (!cols.some((c) => changed(side.cell(row, c), B.cell(row, c)))) continue; // removed on the other side, unchanged here
      clashes.push(`Row “${label(side)}”: removed on one side, changed on the other`);
      (inO ? left : right).push(values);
      continue;
    }
    const a: string[] = [], z: string[] = [];
    for (const c of cols) {
      const o = O.cell(row, c), t = T.cell(row, c), b = B.cell(row, c);
      let both: string | null = null;
      if (o === undefined) both = t ?? "";
      else if (t === undefined || norm(o) === norm(t)) both = o;
      else if (b !== undefined ? norm(o) === norm(b) : norm(o) === "") both = t;
      else if (b !== undefined ? norm(t) === norm(b) : norm(t) === "") both = o;
      if (both === null) { clashes.push(`Row “${label(O)}”, column “${O.name.get(c) || T.name.get(c) || "?"}”`); a.push(o!); z.push(t!); } else { a.push(both); z.push(both); }
    }
    left.push(a); right.push(z);
  }
  const line = (cells: string[]) => `| ${cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
  const render = (rows: string[][]) => [line(cols.map((c) => O.name.get(c) ?? T.name.get(c)!)), line(cols.map((c) => O.align.get(c) ?? T.align.get(c)!)), ...rows.map(line)].join("\n");
  return { ours: render(left), theirs: render(right), clashes };
}
