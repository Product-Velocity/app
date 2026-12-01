import Link from "next/link";
import { WORKSPACE_TABS, workspaceTabHref, type WorkspaceTab } from "@/lib/workspace-tabs";

/**
 * The top of Settings, Workspace (issue #781): the page name, the plan as a word, a few counts that matter (access requests link to the people list),
 * and the numbered sections. Same bar and classes as the GitHub and Jira settings (decision 2026-11-16-tracker-settings-sections).
 */
export function WorkspaceHeader({ name, plan, current, members, projects, lineItems, accessRequests }: {
  name: string; plan: string; current: WorkspaceTab; members: number | null; projects: number | null; lineItems: number | null; accessRequests: number;
}) {
  const noun = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return (
    <>
      <section className="status-header" aria-label="Workspace status">
        <h1>Workspace settings</h1>
        <span className="muted">{name}</span>
        <span className="pill" data-testid="workspace-plan" title="Set by Product Velocity">{plan} plan</span>
        <ul className="status-chips">
          {members !== null && <li>{noun(members, "member", "members")}</li>}
          {projects !== null && <li>{noun(projects, "project", "projects")}</li>}
          {lineItems !== null && <li>{noun(lineItems, "line item", "line items")}</li>}
          {accessRequests > 0 && <li className="chip-warn"><Link href="/settings/members">{noun(accessRequests, "access request", "access requests")} waiting</Link></li>}
        </ul>
      </section>
      <nav aria-label="Workspace settings sections" className="sub-tabs">
        {WORKSPACE_TABS.map((t, n) => (
          <Link key={t.id} href={workspaceTabHref(t.id)} className={current === t.id ? "sub-tab sub-tab-active" : "sub-tab"} aria-current={current === t.id ? "page" : undefined}>
            <span className="sub-tab-n" aria-hidden="true">{n + 1}</span>
            {t.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
