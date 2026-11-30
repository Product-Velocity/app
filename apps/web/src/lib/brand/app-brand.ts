import { appVars, derivePalette } from "@pv/domain";

/**
 * Whether the signed-in workspace shell adopts the company's main and supporting colours (issues #750, #762).
 * Pure: takes the workspace_brand row and plan entitlement, and returns WCAG-derived CSS variables only when
 * the brand is confirmed, enabled for the app (`use_in_app`), and has a valid main colour.
 * Semantic health colours (On Track, At Risk, Delayed, Blocked) are never overridden here.
 */
export type AppBrandRow = {
  status: string;
  use_in_app: boolean;
  primary_color: string | null;
  accent_color: string | null;
};

export function appBrandVarsFor(row: AppBrandRow | null | undefined, brandingAllowed: boolean): Record<string, string> {
  if (!brandingAllowed || !row || row.status !== "confirmed" || !row.use_in_app || !row.primary_color) return {};
  const p = derivePalette(row.primary_color, row.accent_color ?? undefined);
  if (!p.ok) return {};
  return appVars(p.palette);
}

export type AppBrandHeaderRow = AppBrandRow & { display_name: string | null; logo_path: string | null; public_token: string };

/** The company name and logo that replace the Product Velocity logo in the top bar (issue #750), under the same conditions as the colours. */
export function appBrandHeaderFor(row: AppBrandHeaderRow | null | undefined, brandingAllowed: boolean, tenantName: string): { name: string; logoPath: string | null } | null {
  if (!brandingAllowed || !row || row.status !== "confirmed" || !row.use_in_app || !row.primary_color) return null;
  if (!derivePalette(row.primary_color, row.accent_color ?? undefined).ok) return null;
  const name = (row.display_name ?? "").trim() || tenantName.trim() || "Your company";
  return { name, logoPath: row.logo_path && /^[0-9a-f]{32}$/.test(row.public_token) ? `/b/${row.public_token}/logo.png` : null };
}
