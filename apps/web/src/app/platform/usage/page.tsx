import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/session";
import { dailyTotals, summarizeOps, VIA_ORDER, type OpsRow } from "@/lib/usage-stats";

export const metadata = { title: "Usage · Platform · Product Velocity" };

type Row = { tenant_id: string; tenant_name: string; people: number | string; changes: number | string; last_change: string | null };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "None");

/**
 * Usage per workspace for the last 30 days (issue #634): how many different people made a change and how many changes were made, from the
 * audit log. Counts only, per workspace. There is no list of people and no ranking of them (rule 8: no individual metrics).
 */
export default async function PlatformUsagePage() {
  const { supabase } = await requirePlatformAdmin("/platform/usage");
  const { data } = await supabase.rpc("platform_usage_stats", { p_days: 30 });
  const rows = (data ?? []) as Row[];
  const { data: ops } = await supabase.rpc("platform_ops_stats", { p_tenant: null, p_days: 30 });
  const opsRows = ((ops ?? []) as OpsRow[]).map((r) => ({ ...r, day: String(r.day).slice(0, 10) }));
  const summary = summarizeOps(opsRows);
  const today = new Date().toISOString().slice(0, 10);
  const days = dailyTotals(opsRows, today, 30);
  const max = Math.max(1, ...days.map((d) => d.writes));
  const total = days.reduce((a, d) => a + d.writes, 0);
  return (
    <div className="page-wide">
      <h1>Usage</h1>
      <p className="muted">
        The last 30 days in each workspace: how many different people made a change, how many changes were made, and when the last one was. These are team
        numbers read from the audit log. They never name a person. Reading, signing in and AI-assistant reads are not counted here; see All accounts for the last sign-in.
      </p>
      <div className="table-wrap">
        <table className="data-table" data-testid="usage-table">
          <caption className="visually-hidden">Usage per workspace, last 30 days</caption>
          <thead>
            <tr>
              <th scope="col">Workspace</th>
              <th scope="col">People who made a change</th>
              <th scope="col">Changes</th>
              <th scope="col">Last change</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={4}>No workspaces yet.</td></tr>}
            {rows.map((r) => (
              <tr key={r.tenant_id}>
                <td><Link href="/platform">{r.tenant_name}</Link></td>
                <td>{Number(r.people)}</td>
                <td>{Number(r.changes)}</td>
                <td>{when(r.last_change)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Write pressure, last 30 days</h2>
      <p className="muted">
        Recorded changes per day (one per changed field, from the audit log) and where they came from, rolled up each night and kept 13 months. This is the closest free measure of how hard
        each workspace works the database: there is no per-row counter, so nothing here adds load. Today is not in it yet. Counts only, never people.
      </p>
      <figure role="img" aria-label={`All workspaces, changes per day over the last 30 days: ${total} in total`} data-testid="ops-chart" style={{ margin: "0 0 16px" }}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 72 }} aria-hidden="true">
          {days.map((d) => <div key={d.day} title={`${d.day}: ${d.writes}`} style={{ flex: 1, minWidth: 2, height: `${Math.max(d.writes > 0 ? 6 : 1, Math.round((d.writes / max) * 100))}%`, background: d.writes > 0 ? "var(--brand)" : "var(--grey-1)" }} />)}
        </div>
        <figcaption className="muted">{total} changes in 30 days across all workspaces</figcaption>
      </figure>
      <div className="table-wrap">
        <table className="data-table" data-testid="ops-table">
          <caption className="visually-hidden">Changes by source per workspace, last 30 days</caption>
          <thead>
            <tr>
              <th scope="col">Workspace</th>
              <th scope="col">Changes</th>
              <th scope="col">Busiest day</th>
              {VIA_ORDER.map((v) => <th key={v} scope="col">{v}</th>)}
              <th scope="col">AI calls</th>
              <th scope="col">Emails</th>
              <th scope="col">Sync events</th>
              <th scope="col">Sync errors</th>
            </tr>
          </thead>
          <tbody>
            {summary.length === 0 && <tr><td colSpan={VIA_ORDER.length + 7}>Nothing recorded yet. The first nightly rollup fills this in.</td></tr>}
            {summary.map((r) => (
              <tr key={r.tenantId}>
                <td>{r.name}</td>
                <td>{r.changes}</td>
                <td>{r.busiestDay ? `${r.busiestDay} (${r.busiestChanges})` : "None"}</td>
                {VIA_ORDER.map((v) => <td key={v}>{r.bySource[v] ?? 0}</td>)}
                <td>{r.aiCalls}</td>
                <td>{r.emails}</td>
                <td>{r.syncEvents}</td>
                <td>{r.syncErrors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
