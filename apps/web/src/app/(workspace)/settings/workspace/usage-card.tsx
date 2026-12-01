import { dailyTotals, ROLE_ORDER, type WorkspaceStats } from "@/lib/usage-stats";

const ROLE_LABEL: Record<string, string> = { admin: "Admins", creator: "Creators", leadership: "Leadership viewers", commenter: "Commenters", viewer: "Viewers" };
const ALIGN_LABEL: Record<string, string> = { draft: "Draft", open: "Open", closed: "Closed", archived: "Archived" };
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * What is in this workspace and how it is used (issue #773): people by role, projects with their line items, alignment, AI and sync, and changes per day.
 * Team totals only: it never names a person or ranks anyone (rule 8). Admins only; the page decides who sees it.
 */
export function UsageCard({ stats, today }: { stats: WorkspaceStats; today: string }) {
  const p = stats.people;
  const days = dailyTotals(stats.daily.map((d) => ({ day: d.day, writes: d.changes })), today, 30);
  const total = days.reduce((s, d) => s + d.writes, 0);
  const max = Math.max(1, ...days.map((d) => d.writes));
  const busiest = days.reduce((b, d) => (d.writes > b.writes ? d : b), { day: today, writes: 0 });
  const members = Object.values(p.by_role).reduce((s, n) => s + n, 0);
  return (
    <section className="card stack" aria-labelledby="usage-title" id="usage">
      <h2 id="usage-title">Usage</h2>
      <p className="muted">Counts for this workspace, never who did what. Changes per day are read from the audit log once a night, so today is not in the chart yet.</p>

      <h3>People</h3>
      <p data-testid="usage-people">
        <strong>{members}</strong> active {members === 1 ? "member" : "members"}
        {ROLE_ORDER.filter((r) => p.by_role[r]).map((r) => <span key={r}> · {p.by_role[r]} {(ROLE_LABEL[r] ?? r).toLowerCase()}</span>)}
      </p>
      <p className="muted">
        {p.signed_in_30d} signed in and {p.changed_something_30d} made a change in the last 30 days · {p.pending_invites} pending {p.pending_invites === 1 ? "invitation" : "invitations"} · {p.access_requests} {p.access_requests === 1 ? "access request" : "access requests"} waiting{p.paused > 0 ? ` · ${p.paused} paused` : ""}
      </p>

      <h3>Projects and line items</h3>
      {stats.projects.length === 0 ? <p className="muted">No projects yet.</p> : (
        <div className="table-wrap">
          <table className="data-table" data-testid="usage-projects">
            <caption className="visually-hidden">Line items per project</caption>
            <thead><tr><th scope="col">Project</th><th scope="col">Line items</th><th scope="col">In the trash</th><th scope="col">Linked to GitHub</th><th scope="col">Linked to Jira</th></tr></thead>
            <tbody>
              {stats.projects.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.live}</td><td>{r.trashed}</td><td>{r.linked_github}</td><td>{r.linked_jira}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">{stats.documents} {stats.documents === 1 ? "document" : "documents"} written on initiatives.</p>

      <h3>Alignment</h3>
      <p>{Object.keys(stats.alignment).length === 0 ? <span className="muted">No alignment sessions yet.</span> : ["draft", "open", "closed", "archived"].filter((s) => stats.alignment[s]).map((s, i) => <span key={s}>{i > 0 ? " · " : ""}{stats.alignment[s]} {(ALIGN_LABEL[s] ?? s).toLowerCase()}</span>)}</p>

      <h3>AI assistants and trackers</h3>
      <p>
        {stats.ai.connections} {stats.ai.connections === 1 ? "assistant" : "assistants"} connected · {stats.ai.calls_today} calls and {stats.ai.items_today} items written today{stats.ai.items_limit ? ` (daily limit ${stats.ai.items_limit} items)` : ""}
      </p>
      <p className="muted">Last 30 days: {stats.ai.calls_30d} calls, {stats.ai.items_30d} items written, {days.length > 0 ? stats.daily.reduce((s, d) => s + d.sync_events, 0) : 0} GitHub and Jira sync events{stats.daily.some((d) => d.sync_errors > 0) ? ` (${stats.daily.reduce((s, d) => s + d.sync_errors, 0)} with errors)` : ""}.</p>

      <h3>Changes per day</h3>
      <figure
        role="img"
        aria-label={`Changes per day over the last 30 days: ${total} in total${total > 0 ? `, busiest day ${shortDay(busiest.day)} with ${busiest.writes}` : ""}`}
        data-testid="usage-chart"
        style={{ margin: 0 }}
      >
        <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 64 }} aria-hidden="true">
          {days.map((d) => <div key={d.day} title={`${shortDay(d.day)}: ${d.writes}`} style={{ flex: 1, minWidth: 2, height: `${Math.max(d.writes > 0 ? 6 : 1, Math.round((d.writes / max) * 100))}%`, background: d.writes > 0 ? "var(--brand)" : "var(--grey-1)" }} />)}
        </div>
        <figcaption className="muted">{total} {total === 1 ? "change" : "changes"} in 30 days{total > 0 ? ` · busiest day ${shortDay(busiest.day)} (${busiest.writes})` : ""}</figcaption>
      </figure>
    </section>
  );
}
