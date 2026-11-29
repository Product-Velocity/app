import { treeOf, type ReportChild, type ReportChildren } from "./export-xlsx-children";
import type { GridItem } from "./types";

/** A tracker issue (epic, story, task) shown as a row under its initiative when "Show issues" is on. Read only: it is never selected or edited. */
export type IssueRow = {
  __issue: true;
  id: string;
  parentId: string;
  child: ReportChild;
  /** 0 for the first level, 1 for what sits under it. */
  depth: 0 | 1;
  /** The last issue of its initiative: its branch line stops at the row (v1). */
  last: boolean;
  /** Ancestor depths (< depth) that still have a sibling further down under this initiative, so their vertical trunk lines continue uninterrupted. */
  trunkDepths: readonly number[];
  /** True when no further sibling at `depth` follows within the same parent block, so this row's own elbow stops at the midline. */
  branchStopsHalf: boolean;
};

export const isIssueRow = (r: unknown): r is IssueRow => !!r && typeof r === "object" && (r as { __issue?: boolean }).__issue === true;

/** Which issues "Show issues" lists: only these types (none given means every type), and not the ones that are Done or Cancelled in the tracker. */
export type IssueFilter = { types?: readonly string[] | null; hideDone?: boolean };
const keeps = (c: ReportChild, f?: IssueFilter) => (!f?.types?.length || f.types.includes(c.type)) && !(f?.hideDone && c.group === "Done");

function hasLaterSiblingAtDepth(kids: readonly ReportChild[], index: number, targetDepth: number): boolean {
  for (let j = index + 1; j < kids.length; j++) {
    const d = kids[j]!.depth ?? 0;
    if (d < targetDepth) return false;
    if (d === targetDepth) return true;
  }
  return false;
}

/** An initiative's linked tracker issues as rows (Jira first, else GitHub: the first level and, under each, the level below it, e.g. an Initiative's epics with their stories; the Excel report keeps to the first level). None when there are none or they are not loaded yet. */
export function issueRowsOf(row: GridItem, children: ReportChildren, filter?: IssueFilter): IssueRow[] {
  const kids = treeOf(row, children).filter((c) => keeps(c, filter));
  return kids.map((child, i) => {
    const depth = child.depth ?? 0;
    const trunkDepths: number[] = [];
    for (let a = 0; a < depth; a++) {
      if (hasLaterSiblingAtDepth(kids, i, a)) trunkDepths.push(a);
    }
    return {
      __issue: true,
      id: `issue:${row.id}:${child.key}`,
      parentId: row.id,
      child,
      depth,
      last: i === kids.length - 1,
      trunkDepths,
      branchStopsHalf: !hasLaterSiblingAtDepth(kids, i, depth),
    };
  });
}

/** The issues of an initiative in words by tracker status group: "1 To Do · 2 In Progress · 1 Done"; issues without a status group are counted as "Other". */
export function issueSummary(rows: readonly IssueRow[]): string {
  const order = ["To Do", "In Progress", "Done", "Other"] as const;
  const counts = new Map<string, number>();
  for (const r of rows) { const g = r.child.group || "Other"; counts.set(g, (counts.get(g) ?? 0) + 1); }
  return order.filter((g) => counts.has(g)).map((g) => `${counts.get(g)} ${g}`).join(" · ");
}

/** The key of an initiative's issues in the grid's collapsed set. */
export const issuesKey = (initiativeId: string) => `issues:${initiativeId}`;

/** What the chip on an initiative's name cell shows: how many issues, in words, and whether they are folded away. Null when it has none. */
export type IssueInfo = { key: string; count: number; summary: string; collapsed: boolean; /** Issues of this initiative the filter leaves out. */ hidden: number };
export function issueInfoOf(row: GridItem, children: ReportChildren, collapsed: ReadonlySet<string>, filter?: IssueFilter): IssueInfo | null {
  const rows = issueRowsOf(row, children, filter);
  if (rows.length === 0) return null;
  const key = issuesKey(row.id);
  return { key, count: rows.length, summary: issueSummary(rows), collapsed: collapsed.has(key), hidden: treeOf(row, children).length - rows.length };
}

const TYPE_ORDER = ["Epic", "Story", "Task", "Bug", "Sub-task"];
/** The issue types among the linked issues of these initiatives, with how many of each (before any filter): Epic, Story, Task, Bug, Sub-task first, then the others by count. */
export function issueTypeCounts(rows: readonly GridItem[], children: ReportChildren): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) for (const c of treeOf(r, children)) counts.set(c.type, (counts.get(c.type) ?? 0) + 1);
  const rank = (t: string) => { const i = TYPE_ORDER.indexOf(t); return i < 0 ? TYPE_ORDER.length : i; };
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => rank(a.type) - rank(b.type) || b.count - a.count || a.type.localeCompare(b.type));
}

/**
 * "Show issues": the initiative keeps its own data row and its issues follow it as rows, unless the initiative's issues are folded away (the chip on its
 * name cell). Group headers pass through.
 */
export function withIssueRows<T extends GridItem | { __group: true }>(rows: readonly T[], children: ReportChildren, collapsed: ReadonlySet<string>, filter?: IssueFilter): (T | IssueRow)[] {
  const out: (T | IssueRow)[] = [];
  for (const r of rows) {
    out.push(r);
    if ("__group" in r) continue;
    if (collapsed.has(issuesKey((r as GridItem).id))) continue;
    out.push(...issueRowsOf(r as GridItem, children, filter));
  }
  return out;
}
