import Link from "next/link";
import { requireWorkspace } from "@/lib/session";
import { SettingsHeader } from "@/components/settings-header";
import { IncomingClient } from "@/features/incoming/incoming-client";
import { EpicsView } from "@/features/incoming/epics-view";
import { loadEpicCoverage, loadGithubEpicCoverage } from "@/features/incoming/load-epics";
import { needsDecision } from "@/lib/atlassian/epic-coverage";
import { AutoRefresh } from "../settings/integrations/github/auto-refresh";
import { checkGithubNow } from "../settings/integrations/github/actions";

export const metadata = { title: "Incoming · Product Velocity" };

/** "Check GitHub now" reads every issue of the connected repositories: allow the longest run the plan offers. */
export const maxDuration = 60;

/** Issues in the tracker that are not initiatives: pull in, ignore, and the rules for new arrivals (R-024). */
export default async function IncomingPage({ searchParams }: { searchParams: Promise<{ status?: string; why?: string; t?: string; tracker?: string; view?: string }> }) {
  const { status, why, t, tracker: wanted, view } = await searchParams;
  const { supabase, active } = await requireWorkspace("/incoming");
  const { data: conn } = await supabase.from("github_connections").select("id, last_check_at, last_check_summary").eq("tenant_id", active.tenantId).eq("state", "connected").maybeSingle();
  const { data: jiraConn } = await supabase.from("jira_connections").select("id").eq("tenant_id", active.tenantId).eq("state", "connected").limit(1).maybeSingle();
  if (!conn && !jiraConn) {
    return (
      <div className="page-full settings-page">
        <SettingsHeader title="Incoming" base="/incoming" state="Not connected" />
        <p>This workspace is not connected to GitHub or Jira yet. {active.role === "admin" ? <><Link href="/settings/integrations/github">Connect GitHub</Link> or <Link href="/settings/integrations/jira">connect Jira</Link></> : "An admin can connect one in Settings > Integrations."}</p>
      </div>
    );
  }
  // GitHub first when both are connected; ?tracker=jira shows the Jira list
  const tracker: "github" | "jira" = conn && jiraConn ? (wanted === "jira" ? "jira" : "github") : jiraConn ? "jira" : "github";
  const canEdit = ["creator", "admin"].includes(active.role);
  /** The header and one bar: issues and epics of each connected tracker. The count is known only for the tracker on screen. */
  const top = (onEpics: boolean, open: number | null) => {
    const both = Boolean(conn && jiraConn);
    const tabs = (["github", "jira"] as const).filter((x) => (x === "github" ? conn : jiraConn)).flatMap((x) => {
      const name = both ? `${x === "jira" ? "Jira" : "GitHub"} ` : "";
      const base = x === "jira" ? "/incoming?tracker=jira" : "/incoming";
      const here = x === tracker;
      return [
        { href: base, label: both ? `${name}issues` : "Issues", on: here && !onEpics },
        { href: `${base}${x === "jira" ? "&" : "?"}view=epics`, label: `${both ? `${name}epics` : "Epics"}${here && open !== null ? ` (${open})` : ""}`, on: here && onEpics },
      ];
    });
    return (
      <>
        <SettingsHeader title="Incoming" base="/incoming" />
        <nav className="sub-tabs" aria-label="Incoming lists">
          {tabs.map((x) => <Link key={x.href} href={x.href} className={x.on ? "sub-tab sub-tab-active" : "sub-tab"} aria-current={x.on ? "page" : undefined}>{x.label}</Link>)}
        </nav>
      </>
    );
  };
  if (tracker === "jira") {
    const { data: projects } = await supabase.from("projects").select("id, name").eq("tenant_id", active.tenantId).eq("tracker", "jira").order("name");
    const epics = await loadEpicCoverage(supabase, active.tenantId);
    const onEpics = view === "epics";
    const openEpics = epics.projects.length > 0 ? needsDecision(epics.rows) : null;
    if (onEpics) {
      return (
        <div className="page-full settings-page">
          {top(true, openEpics)}
          <EpicsView rows={epics.rows} initiatives={epics.initiatives} projects={epics.projects} lastRead={epics.lastRead} canEdit={canEdit} canAdmin={active.role === "admin"} />
        </div>
      );
    }
    return (
      <div className="page-full settings-page">
        {top(false, openEpics)}
        <IncomingClient tracker="jira" tenantId={active.tenantId} projects={(projects ?? []) as { id: string; name: string }[]} canEdit={canEdit} canAdmin={active.role === "admin"} />
      </div>
    );
  }
  const ghEpics = await loadGithubEpicCoverage(supabase, active.tenantId);
  const onGhEpics = view === "epics";
  const openEpics = ghEpics.projects.length > 0 ? needsDecision(ghEpics.rows) : null;
  if (onGhEpics) {
    return (
      <div className="page-full settings-page">
        {top(true, openEpics)}
        <EpicsView tracker="github" rows={ghEpics.rows} initiatives={ghEpics.initiatives} projects={ghEpics.projects} lastRead={ghEpics.lastRead} canEdit={canEdit} canAdmin={active.role === "admin"} />
      </div>
    );
  }
  const { data: projects } = await supabase.from("projects").select("id, name").eq("tenant_id", active.tenantId).or("tracker.is.null,tracker.eq.github").order("name");
  const c = conn as { last_check_at: string | null; last_check_summary: string | null };
  // "started" until a check that finished after the click has left its result
  const running = status === "started" && !(c.last_check_at && Date.parse(c.last_check_at) >= Number(t ?? 0));
  return (
    <div className="page-full settings-page">
      {top(false, openEpics)}
      <div className="incoming-check">
        <span className="muted" role="status">
          {running ? "Checking GitHub in the background. The list updates by itself when it is done (up to a minute)." : c.last_check_at ? `Last check ${new Date(c.last_check_at).toLocaleString("en-GB")}: ${c.last_check_summary}` : "GitHub has not been checked yet."}
        </span>
        {status === "error" && why && <span role="alert" className="notice">Reason: {why.slice(0, 200)}</span>}
        {active.role === "admin" && (
          <form action={checkGithubNow}>
            <input type="hidden" name="from" value="incoming" />
            <button className="btn" type="submit">Check GitHub now</button>
          </form>
        )}
        {running && <AutoRefresh everyMs={3000} maxTries={30} />}
      </div>
      <IncomingClient key={c.last_check_at ?? "none"} tenantId={active.tenantId} projects={(projects ?? []) as { id: string; name: string }[]} canEdit={canEdit} canAdmin={active.role === "admin"} />
    </div>
  );
}
