// Account: its sections (issue #831), one address each, like Workspace settings.

export const ACCOUNT_TABS = [
  { id: "profile", label: "Profile" },
  { id: "security", label: "Sign-in & security" },
  { id: "workspaces", label: "Workspaces" },
] as const;

export type AccountTab = (typeof ACCOUNT_TABS)[number]["id"];

/** The section a `?tab=` value names; anything unknown (or missing) is the profile. */
export function parseAccountTab(value: string | string[] | undefined): AccountTab {
  const v = Array.isArray(value) ? value[0] : value;
  return ACCOUNT_TABS.find((t) => t.id === v)?.id ?? "profile";
}

export function accountTabHref(tab: AccountTab, status?: string): string {
  const q = new URLSearchParams();
  if (tab !== "profile") q.set("tab", tab);
  if (status) q.set("status", status);
  const s = q.toString();
  return s ? `/account?${s}` : "/account";
}
