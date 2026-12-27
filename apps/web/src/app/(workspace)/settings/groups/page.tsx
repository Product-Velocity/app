import { requireWorkspace } from "@/lib/session";
import { canOpenWorkspaceSettings } from "@/lib/roles";
import { GroupsPanel } from "./panel";

export const metadata = { title: "Initiative Groups · Product Velocity" };

export default async function GroupsPage() {
  const { active } = await requireWorkspace("/settings/groups");
  if (!canOpenWorkspaceSettings(active)) {
    return (
      <div className="page-narrow">
        <h1>Initiative Groups</h1>
        <p className="muted">Admins keep this list tidy. To use a group, type its name in the Initiative Group column; if you can edit, a new name makes a new group.</p>
      </div>
    );
  }
  return (
    <div className="page-narrow">
      <h1>Initiative Groups</h1>
      <p className="muted">
        Anyone who can edit adds a group by typing it in the roadmap, quick-add or an import. Admins keep the list tidy here:
        rename a group, merge two groups, or retire one nobody uses. The list is shared by every project.
      </p>
      <GroupsPanel tenantId={active.tenantId} canAdmin={active.role === "admin"} />
    </div>
  );
}
