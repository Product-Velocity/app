import { notFound } from "next/navigation";
import { PeopleRoster, rosterName } from "../../(workspace)/settings/members/people-roster";
import { HarnessShell } from "../accounts/shell";
import { HarnessMembers } from "./harness";

/** Test page for the Workspace Members grid with in-memory data. Disabled unless the build sets NEXT_PUBLIC_E2E_HARNESS=1. */
export default async function MembersHarness({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.NEXT_PUBLIC_E2E_HARNESS !== "1") notFound();
  const q = await searchParams;
  if (q.role === "viewer") {
    return (
      <HarnessShell><div className="shell" data-ux="v2"><main className="content"><div className="page-narrow">
        <PeopleRoster workspaceName="Meridian Media" rows={[
          { id: "m1", name: "Lena Ortiz", role: "admin", isApprover: true, self: false },
          { id: "m2", name: "Omar Haddad", role: "creator", isApprover: false, self: false },
          { id: "m3", name: rosterName(null, null, "sam.lee@meridian.test"), role: "viewer", isApprover: false, self: true },
        ]} />
      </div></main></div></HarnessShell>
    );
  }
  return <HarnessMembers admin={q.role !== "staff"} />;
}
