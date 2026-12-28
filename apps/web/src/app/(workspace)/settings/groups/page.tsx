import { requireWorkspace } from "@/lib/session";
import { canOpenWorkspaceSettings } from "@/lib/roles";
import { SettingsHeader } from "@/components/settings-header";
import { GroupsPanel } from "./panel";

export const metadata = { title: "Initiative Groups · Product Velocity" };

export default async function GroupsPage() {
  const { active } = await requireWorkspace("/settings/groups");
  if (!canOpenWorkspaceSettings(active)) {
    return (
      <div className="page-full settings-page">
        <SettingsHeader title="Initiative Groups" base="/settings/groups" />
        <p className="muted">Admins keep this list tidy. To use a group, type its name in the Initiative Group column; if you can edit, a new name makes a new group.</p>
      </div>
    );
  }
  return (
    <div className="page-full settings-page">
      <SettingsHeader title="Initiative Groups" base="/settings/groups" />
      <p className="muted">
        Anyone who can edit adds a group by typing it in the roadmap, quick-add or an import. Admins keep the list tidy here:
        rename a group, merge two groups, or retire one nobody uses. The list is shared by every project.
      </p>
      <GroupsPanel tenantId={active.tenantId} canAdmin={active.role === "admin"} />
    </div>
  );
}
