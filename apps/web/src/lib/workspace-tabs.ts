// Settings, Workspace: its sections (issue #781). One address per section so a section can be linked, bookmarked and reached with the back button.

export const WORKSPACE_TABS = [
  { id: "overview", label: "Overview & usage" },
  { id: "general", label: "General & access" },
  { id: "projects", label: "Projects & gates" },
] as const;

export type WorkspaceTab = (typeof WORKSPACE_TABS)[number]["id"];

/** The section a `?tab=` value names; anything unknown (or missing) is the overview. */
export function parseWorkspaceTab(value: string | string[] | undefined): WorkspaceTab {
  const v = Array.isArray(value) ? value[0] : value;
  return WORKSPACE_TABS.find((t) => t.id === v)?.id ?? "overview";
}

export function workspaceTabHref(tab: WorkspaceTab): string {
  return tab === "overview" ? "/settings/workspace" : `/settings/workspace?tab=${tab}`;
}
