// Issue #773: the shapes and the small sums behind the usage screens. Counts only, never people (rule 8).

export type OpsRow = {
  tenant_id: string; tenant_name: string; day: string; writes: number; writers: number; writes_by_via: Record<string, number>;
  ai_calls: number; ai_items: number; emails: number; sync_events: number; sync_errors: number;
};

export type WorkspaceStats = {
  people: { by_role: Record<string, number>; paused: number; access_requests: number; pending_invites: number; signed_in_30d: number; changed_something_30d: number };
  projects: { id: string; name: string; tracker: string | null; live: number; trashed: number; linked_github: number; linked_jira: number }[];
  documents: number;
  alignment: Record<string, number>;
  ai: { connections: number; calls_today: number; items_today: number; items_limit: number | null; calls_30d: number; items_30d: number };
  daily: { day: string; changes: number; people: number; ai_calls: number; sync_events: number; sync_errors: number }[];
};

export const VIA_ORDER = ["UI", "MCP", "API", "GitHub webhook", "import", "system"] as const;

export type OpsSummary = {
  tenantId: string; name: string; changes: number; busiestDay: string | null; busiestChanges: number;
  bySource: Record<string, number>; aiCalls: number; emails: number; syncEvents: number; syncErrors: number;
};

/** One line per workspace from the per-day rows: totals, the busiest day and the split by where the changes came from. */
export function summarizeOps(rows: OpsRow[]): OpsSummary[] {
  const by = new Map<string, OpsSummary>();
  for (const r of rows) {
    let s = by.get(r.tenant_id);
    if (!s) { s = { tenantId: r.tenant_id, name: r.tenant_name, changes: 0, busiestDay: null, busiestChanges: 0, bySource: {}, aiCalls: 0, emails: 0, syncEvents: 0, syncErrors: 0 }; by.set(r.tenant_id, s); }
    s.changes += r.writes;
    if (r.writes > s.busiestChanges) { s.busiestChanges = r.writes; s.busiestDay = r.day; }
    for (const [via, n] of Object.entries(r.writes_by_via ?? {})) s.bySource[via] = (s.bySource[via] ?? 0) + n;
    s.aiCalls += r.ai_calls; s.emails += r.emails; s.syncEvents += r.sync_events; s.syncErrors += r.sync_errors;
  }
  return [...by.values()].sort((a, b) => b.changes - a.changes || a.name.localeCompare(b.name));
}

/** Total changes per calendar day across the rows, for the last `days` days ending on `end` (UTC, YYYY-MM-DD), zero where nothing happened. */
export function dailyTotals(rows: { day: string; writes: number }[], end: string, days: number): { day: string; writes: number }[] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r.day.slice(0, 10), (sums.get(r.day.slice(0, 10)) ?? 0) + r.writes);
  const out: { day: string; writes: number }[] = [];
  const last = Date.parse(`${end}T00:00:00Z`);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(last - i * 86_400_000).toISOString().slice(0, 10);
    out.push({ day: d, writes: sums.get(d) ?? 0 });
  }
  return out;
}

export const ROLE_ORDER = ["admin", "creator", "leadership", "commenter", "viewer"] as const;
