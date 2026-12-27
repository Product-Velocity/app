import { formatDate, summarizeProfile, type ProfileSections } from "@pv/domain";
import { requireWorkspace } from "@/lib/session";
import { parseTab } from "@/components/settings-header";
import { BrandHash } from "./brand-hash";
import { PROFILE_TABS, ProfileHeader, ProfileTab, type ProfileView } from "./view";
import { BrandCard, type BrandRow, type ThemeRow } from "./brand-card";
import { brandUse } from "@/lib/entitlements";
import { supabaseFileStore } from "@/lib/files/store";

export const metadata = { title: "Company profile · Product Velocity" };

type Row = { status: string; version: number; ai_draft: boolean; researched_at: string | null; confirmed_at: string | null; sections: ProfileSections };

/** What Claude knows about the company (issue #269): the profile it drafts from public sources and an admin confirms. */
export default async function CompanyProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const tab = parseTab(PROFILE_TABS, (await searchParams).tab);
  const { supabase, active } = await requireWorkspace("/settings/company-profile");
  const [t, p] = await Promise.all([
    supabase.from("tenants").select("company_url").eq("id", active.tenantId).maybeSingle(),
    supabase.from("company_profiles").select("status, version, ai_draft, researched_at, confirmed_at, sections").eq("tenant_id", active.tenantId).maybeSingle(),
  ]);
  const url = (t.data as { company_url: string | null } | null)?.company_url ?? null;
  const row = (p.data as Row | null) ?? null;
  const sum = summarizeProfile(row);
  const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10), new Date()) : null);
  const isAdmin = active.role === "admin";
  // the brand (issue #750): the row, the logo as a data address for the preview (it is private until the brand is confirmed), and whether the plan has branding
  const { data: b } = await supabase.from("workspace_brand").select("display_name, primary_color, accent_color, heading_font, body_font, source, source_note, status, ai_draft, version, confirmed_at, use_on_voting, use_in_app, logo_path").eq("tenant_id", active.tenantId).maybeSingle();
  const brandRaw = (b as (Omit<BrandRow, "has_logo"> & { logo_path: string | null }) | null) ?? null;
  let logoDataUrl: string | null = null;
  if (brandRaw?.logo_path) { const bytes = await supabaseFileStore().get(brandRaw.logo_path).catch(() => null); if (bytes) logoDataUrl = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`; }
  const { data: themeRows } = await supabase.from("workspace_brand_files").select("kind, file_name, theme").eq("tenant_id", active.tenantId).order("kind");
  const brand: BrandRow | null = brandRaw ? { ...brandRaw, has_logo: !!brandRaw.logo_path } : null;
  const plan = await brandUse(supabase, active.tenantId);
  const brandAllowed = plan.brand;
  const profile: ProfileView = {
    sections: (row?.sections ?? {}) as Record<string, string>, version: row?.version ?? null, state: sum.state, aiDraft: Boolean(sum.ai_draft), stale: Boolean(sum.stale),
    confirmedOn: day(row?.confirmed_at ?? null), researchedOn: day(row?.researched_at ?? null),
  };
  return (
    <div className="page-narrow settings-page">
      <ProfileHeader profile={sum.state} brand={brand?.status ?? "none"} current={tab} />
      {tab === "profile" && <><BrandHash /><ProfileTab profile={profile} url={url} canEdit={isAdmin} /></>}
      {tab === "brand" && (brandAllowed
        ? <BrandCard brand={brand} companyUrl={url} logoDataUrl={logoDataUrl} canEdit={isAdmin && !active.platform} themes={(themeRows ?? []) as ThemeRow[]} tenantId={active.tenantId} useAllowed={{ app: plan.app, voting: plan.voting }} />
        : <section className="card stack"><h2>Brand</h2><p className="muted">Company branding is not part of this workspace&apos;s plan.</p></section>)}
    </div>
  );
}
