import { canEditItems, docKindLabel, formatDate, summarizeProfile, type ProfileSections } from "@pv/domain";
import { SettingsHeader } from "@/components/settings-header";
import { requireWorkspace } from "@/lib/session";
import { CompanyConfluenceImport } from "@/features/portfolio/company-confluence";
import { confluenceStatus } from "@/features/portfolio/share-state";
import { companyConfluence } from "@/lib/confluence/company";
import { confluenceSiteFor } from "@/lib/confluence/server";
import { changeDocuments } from "./actions";
import { DocumentsGrid } from "./documents-grid";
import type { DocumentStatus } from "./rules";

export const metadata = { title: "Documents · Product Velocity" };

type Row = { id: string; kind: string; title: string; status: string; version: number; ai_draft: boolean; ai_tool: string | null; updated_at: string };

/**
 * One list of what the workspace knows in writing (issue #565): the company profile and the documents that belong to the workspace itself
 * (vision, strategy, north star, weekly updates ...). Documents on an initiative stay on its Spec tab.
 */
export default async function DocumentsPage() {
  const { supabase, active } = await requireWorkspace("/documents");
  const [docs, p] = await Promise.all([
    supabase.from("workspace_documents").select("id, kind, title, status, version, ai_draft, ai_tool, updated_at").eq("tenant_id", active.tenantId).order("updated_at", { ascending: false }).limit(200),
    supabase.from("company_profiles").select("status, version, ai_draft, researched_at, confirmed_at, updated_at, sections").eq("tenant_id", active.tenantId).maybeSingle(),
  ]);
  const list = (docs.data ?? []) as Row[];
  const profile = (p.data as { status: string; version: number; ai_draft: boolean; researched_at: string | null; confirmed_at: string | null; updated_at: string; sections: ProfileSections } | null) ?? null;
  const sum = summarizeProfile(profile);
  const canPublish = active.role === "creator" || active.role === "admin";
  const [conf, site] = await Promise.all([companyConfluence(supabase, active.tenantId, list), canPublish ? confluenceSiteFor(active.tenantId) : null]);
  const day = (iso: string) => formatDate(iso.slice(0, 10), new Date());
  return (
    <div className="page-full settings-page">
      <SettingsHeader title="Documents" base="/documents" facts={[`${list.length} ${list.length === 1 ? "document" : "documents"} and the company profile`]} />
      <p className="muted">What belongs to the whole workspace: vision, strategy, the north star, weekly updates. Documents about one initiative are on its Spec tab.</p>
      {site && <CompanyConfluenceImport show="requests" tenantId={active.tenantId} requests={conf.imports} />}
      <DocumentsGrid
        change={changeDocuments}
        rights={{ canEdit: canEditItems(active.role), isApprover: active.isApprover, isAdmin: active.role === "admin" }}
        tools={site ? <CompanyConfluenceImport show="button" tenantId={active.tenantId} requests={[]} /> : undefined}
        profile={{ state: sum.state, aiDraft: Boolean(sum.ai_draft), updated: profile ? day(profile.updated_at) : null, version: profile?.version ?? null }}
        rows={list.map((d) => {
          const page = conf.pages.get(d.id);
          return {
            id: d.id, title: d.title, kind: docKindLabel(d.kind), status: d.status as DocumentStatus, aiDraft: d.ai_draft, version: d.version, updated: day(d.updated_at),
            confluence: conf.publish.has(d.id) || conf.refresh.has(d.id) ? "Request waiting" : page?.linked ? confluenceStatus(page).chip : null,
          };
        })}
      />
    </div>
  );
}
