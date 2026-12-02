import type { requireWorkspace } from "@/lib/session";

type Supabase = Awaited<ReturnType<typeof requireWorkspace>>["supabase"];

/** The features a plan can include (issue #768). Keys live here so the code and the tests know every one; the database stores only what a plan or an account sets. */
export const FEATURES = ["branding", "branding_app", "branding_voting"] as const;
export type Feature = (typeof FEATURES)[number];

/** `track` never blocks, `soft` shows an upgrade note, `hard` is refused by the database (PV031). Every plan row starts as `track`. */
export type FeatureMode = "track" | "soft" | "hard";
export type FeatureState = { enabled: boolean; limit: number | null; mode: FeatureMode; blocked: boolean };

/** Whether the workspace's plan includes a feature. Asked in one place (the database function `tenant_has_feature`): only a `hard` row that is off says no. */
export async function hasFeature(supabase: Supabase, tenantId: string, feature: Feature): Promise<boolean> {
  const { data } = await supabase.rpc("tenant_has_feature", { p_tenant: tenantId, p_feature: feature });
  return data !== false;
}

/** What a screen needs to show a lock or an upgrade note. An unreadable answer is "on, tracked": a screen never locks on a failed lookup. */
export async function featureState(supabase: Supabase, tenantId: string, feature: Feature): Promise<FeatureState> {
  const { data } = await supabase.rpc("tenant_feature_state", { p_tenant: tenantId, p_feature: feature });
  const s = (data ?? null) as Partial<FeatureState> | null;
  const mode = s?.mode === "soft" || s?.mode === "hard" ? s.mode : "track";
  return { enabled: s?.enabled !== false, limit: typeof s?.limit === "number" ? s.limit : null, mode, blocked: s?.blocked === true };
}

/**
 * Where a workspace's confirmed brand may be used (Ashu, 2026-12-02, `docs/decisions/2026-12-02-brand-by-plan.md`). `branding` is the brand itself (identity, detection, template
 * files); `branding_app` and `branding_voting` are the platform owner's say over using it in the interface and on voting screens and emails. A key nobody set is on.
 */
export type BrandUse = { brand: boolean; app: boolean; voting: boolean };

export async function brandUse(supabase: Supabase, tenantId: string): Promise<BrandUse> {
  const [brand, app, voting] = await Promise.all([hasFeature(supabase, tenantId, "branding"), hasFeature(supabase, tenantId, "branding_app"), hasFeature(supabase, tenantId, "branding_voting")]);
  return { brand, app: brand && app, voting: brand && voting };
}
