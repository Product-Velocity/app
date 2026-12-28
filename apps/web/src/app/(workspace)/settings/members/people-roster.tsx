import { SettingsHeader } from "@/components/settings-header";
import { ROLE_LABEL, type Role } from "@/lib/roles";

export type RosterRow = { id: string; name: string; role: Role; isApprover: boolean; self: boolean };

/** How a person is named here. No profile name yet: the part of the address before the @, never the address itself. */
export const rosterName = (first: string | null | undefined, last: string | null | undefined, email: string) =>
  [first, last].filter(Boolean).join(" ").trim() || (email.split("@")[0] ?? "");

/** Everybody who is not an admin (issue #831): who is here and who approves. Addresses, logins and statuses stay with the admins. */
export function PeopleRoster({ rows, workspaceName }: { rows: RosterRow[]; workspaceName: string }) {
  return (
    <>
      <SettingsHeader title="People" base="/settings/members" facts={[`${rows.length} ${rows.length === 1 ? "person" : "people"}`]} />
      <p className="muted">Who works in {workspaceName}. Admins invite people and change roles.</p>
      <div className="card">
        <table className="table">
          <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Approver</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}><th scope="row">{r.name}{r.self && <span className="muted"> (you)</span>}</th><td>{ROLE_LABEL[r.role]}</td><td>{r.isApprover ? "Yes" : <span className="muted">No</span>}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
