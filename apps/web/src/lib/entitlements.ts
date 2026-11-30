import type { requireWorkspace } from "@/lib/session";

type Supabase = Awaited<ReturnType<typeof requireWorkspace>>["supabase"];

/** The features a plan can include (issue #768). Keys live here so the code and the tests know every one; the database stores only what a plan or an account sets. */
export const FEATURES = ["branding"] as const;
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
