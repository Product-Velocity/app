/**
 * The account is part of the address: /w/{account}/{page}. The proxy strips the prefix and passes the account on as a header, so every page
 * keeps its normal route and switching accounts keeps the current tab (R-111 FR-1.3). The check that the person may open the account is
 * made by requireWorkspace(), never here.
 */
const PREFIX = /^\/w\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/.*)?$/i;
const UX_V1_PREFIX = /^\/v1(\/.*)?$/;

export type UxVersion = "v1" | "v2";
export const DEFAULT_PAGE = "/portfolio";

/** Strips `/v1` when the person opened the preserved v1 UX (`/v1`, `/v1/portfolio`, `/v1/w/{account}/gantt`). */
export function parseUxPath(pathname: string): { ux: UxVersion; rest: string } {
  const m = UX_V1_PREFIX.exec(pathname);
  if (!m) return { ux: "v2", rest: pathname };
  const rest = m[1] && m[1] !== "/" ? m[1] : "/app";
  return { ux: "v1", rest };
}

/** Keeps a workspace link inside `/v1` when the person is using the v1 UX. */
export function withUxPrefix(href: string, ux: UxVersion): string {
  if (ux !== "v1" || !href.startsWith("/") || href === "/v1" || href.startsWith("/v1/")) return href;
  return href === "/" ? "/v1" : `/v1${href}`;
}

export function parseAccountPath(pathname: string): { tenantId: string; rest: string } | null {
  const { rest: inner } = parseUxPath(pathname);
  const m = PREFIX.exec(inner);
  if (!m) return null;
  const rest = m[2] && m[2] !== "/" ? m[2] : DEFAULT_PAGE;
  return { tenantId: m[1]!.toLowerCase(), rest };
}

/** The page without any `/v1` or account prefix, for links that must keep the tab. */
export function stripAccountPath(pathname: string): string {
  const { rest } = parseUxPath(pathname);
  return parseAccountPath(rest)?.rest ?? rest;
}

/** The same page in another account. Keeps the UX prefix (`/v1`), the tab and the query string. */
export function accountHref(tenantId: string, pathname: string, search = ""): string {
  const { ux } = parseUxPath(pathname);
  const page = stripAccountPath(pathname);
  const target = page === "/" || page === "" || page === "/app" ? DEFAULT_PAGE : page;
  return withUxPrefix(`/w/${tenantId}${target}${search}`, ux);
}

/** Tabs that exist in every account. Anything else (an item, a setting) falls back to the grid when the account changes, as ids are per account. */
const TAB_ROOTS = ["/portfolio", "/gantt", "/cards", "/leadership", "/alignment", "/settings", "/account", "/trash", "/home", "/incoming", "/decisions", "/attention", "/more", "/for-you", "/new", "/share"];
export function tabHref(tenantId: string, pathname: string): string {
  const { ux } = parseUxPath(pathname);
  const page = stripAccountPath(pathname);
  const root = TAB_ROOTS.find((r) => page === r || page.startsWith(`${r}/`));
  if (!root) return withUxPrefix(`/w/${tenantId}${DEFAULT_PAGE}`, ux);
  const perAccountId = root === "/portfolio" || root === "/alignment"; // /portfolio/{item}, /alignment/{session}
  return withUxPrefix(`/w/${tenantId}${perAccountId ? root : page}`, ux);
}

const SCREEN: [string, string][] = [
  ["/portfolio", "grid"], ["/gantt", "gantt"], ["/cards", "cards"], ["/leadership", "leadership"], ["/alignment", "alignment"],
  ["/api/sync", "grid"], ["/settings/members", "members"], ["/settings/workspace", "workspace-settings"], ["/settings/integrations", "integrations"], ["/settings", "settings"],
  ["/account", "account"], ["/decisions", "decisions"], ["/attention", "attention"], ["/incoming", "incoming"], ["/trash", "trash"], ["/platform", "platform"],
];

/** A short label for the audit log: which screen a change came from. Advisory context only; it grants nothing. */
export function screenOf(pathname: string): string | null {
  const page = stripAccountPath(pathname);
  return SCREEN.find(([root]) => page === root || page.startsWith(`${root}/`))?.[1] ?? null;
}
