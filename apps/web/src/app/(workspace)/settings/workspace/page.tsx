import Link from "next/link";
import { requireWorkspace } from "@/lib/session";
import { canOpenWorkspaceSettings } from "@/lib/roles";
import { countryOptions, currencyOptions, timeZoneOptions } from "@/lib/workspace-profile";
import { WorkspaceForm } from "./form";
import { ProjectsCard, type ProjectRow } from "./projects-card";
import { GateApprovers } from "@/features/gates/gate-approvers";
import { UsageCard } from "./usage-card";
import { WorkspaceHeader } from "./header";
import { parseWorkspaceTab } from "@/lib/workspace-tabs";
import type { WorkspaceStats } from "@/lib/usage-stats";

export const metadata = { title: "Workspace settings · Product Velocity" };

export default async function WorkspaceSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tab = parseWorkspaceTab((await searchParams).tab);
  const { supabase, active } = await requireWorkspace("/settings/workspace");
  // Issue #764: the menu link is admin-only, so the page is too. Nothing is loaded for anyone else.
  if (!canOpenWorkspaceSettings(active)) {
    return (
      <div className="page-full settings-page">
        <h1>Workspace settings</h1>
        <p className="muted">Only workspace admins can open these settings. Ask an admin of {active.tenantName} if something needs to change. <Link href="/settings/members">Who is in this workspace</Link></p>
      </div>
    );
  }
  const { data } = await supabase.from("tenants").select("name, plan, country, currency, time_zone, allowed_email_domains, restrict_invites_to_domains, auto_join_authorized_domains, require_strong_sign_in, trust_provider_sign_in, company_url").eq("id", active.tenantId).single();
  const t = data as { name: string; plan: string | null; country: string | null; currency: string | null; time_zone: string | null; allowed_email_domains: string[]; restrict_invites_to_domains: boolean; auto_join_authorized_domains: boolean; require_strong_sign_in: boolean; trust_provider_sign_in: boolean; company_url: string | null } | null;
  // Projects (issue #526): admins rename and delete; the counts name what a delete would remove (the Trash is read through its own function)
  let projectRows: ProjectRow[] = [];
  if (tab === "projects" && active.role === "admin" && !active.platform) {
    const [{ data: ps }, { data: live }, { data: trashed }] = await Promise.all([
      supabase.from("projects").select("id, name, tracker, alignment_coins_total, alignment_coins_max_per_item").eq("tenant_id", active.tenantId).order("name"),
      supabase.from("items").select("home_project_id").eq("tenant_id", active.tenantId).is("deleted_at", null).limit(20000),
      supabase.rpc("trashed_items", { p_tenant: active.tenantId }),
    ]);
    const count = (rows: { home_project_id?: string | null }[] | null | undefined) => { const m = new Map<string, number>(); for (const r of rows ?? []) if (r.home_project_id) m.set(r.home_project_id, (m.get(r.home_project_id) ?? 0) + 1); return m; };
    const liveBy = count(live as { home_project_id: string }[] | null);
    const trashedBy = count(trashed as { home_project_id: string }[] | null);
    projectRows = ((ps ?? []) as { id: string; name: string; tracker: string | null; alignment_coins_total: number; alignment_coins_max_per_item: number }[]).map((p) => ({ id: p.id, name: p.name, tracker: p.tracker === "jira" || p.tracker === "github" ? p.tracker : null, live: liveBy.get(p.id) ?? 0, trashed: trashedBy.get(p.id) ?? 0, coinsTotal: p.alignment_coins_total, coinsMax: p.alignment_coins_max_per_item }));
  }
  const { data: states } = tab === "general" ? await supabase.rpc("workspace_domain_states", { p_tenant: active.tenantId }) : { data: null };
  const domainStates = Object.fromEntries(((states ?? []) as { domain: string; works: boolean }[]).map((d) => [d.domain, d.works]));
  const { data: usage } = await supabase.rpc("workspace_admin_stats", { p_tenant: active.tenantId });
  const stats = (usage ?? null) as WorkspaceStats | null;
  const canEdit = active.role === "admin" && !active.platform;
  const lineItems = stats ? stats.projects.reduce((n, p) => n + p.live, 0) : null;
  const members = stats ? Object.values(stats.people.by_role).reduce((n, v) => n + v, 0) : null;
  return (
    <div className="page-full settings-page">
      <WorkspaceHeader
        name={t?.name ?? active.tenantName}
        plan={t?.plan ?? "Trial"}
        current={tab}
        members={members}
        projects={stats ? stats.projects.length : null}
        lineItems={lineItems}
        accessRequests={stats?.people.access_requests ?? 0}
      />
      {tab === "overview" && (stats ? <UsageCard stats={stats} today={new Date().toISOString().slice(0, 10)} /> : <p className="muted">Usage could not be loaded. Try again in a moment.</p>)}
      {tab === "general" && (
        <>
          <p className="muted">The organization profile and who can ask to join it.{active.role !== "admin" && " Platform staff can read these; only the account's admins change them."}</p>
          <WorkspaceForm
            canEdit={active.role === "admin"}
            domainStates={domainStates}
            countries={countryOptions()}
            currencies={currencyOptions()}
            timeZones={timeZoneOptions()}
            values={{ name: t?.name ?? active.tenantName, country: t?.country ?? "", currency: t?.currency ?? "", timeZone: t?.time_zone ?? "", domains: (t?.allowed_email_domains ?? []).join(", "), restrictInvites: t?.restrict_invites_to_domains ?? false, autoJoin: t?.auto_join_authorized_domains ?? true, requireStrong: t?.require_strong_sign_in ?? false, trustProvider: t?.trust_provider_sign_in ?? false, companyUrl: t?.company_url ?? "" }}
          />
        </>
      )}
      {tab === "projects" && (
        <>
          {canEdit ? <ProjectsCard projects={projectRows} canEdit /> : <p className="muted">Projects are changed by the workspace&rsquo;s admins.</p>}
          <GateApprovers tenantId={active.tenantId} canEdit={canEdit} />
        </>
      )}
    </div>
  );
}
