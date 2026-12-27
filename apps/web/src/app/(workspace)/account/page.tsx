import Link from "next/link";
import { requireWorkspace } from "@/lib/session";
import { leaveMessage, profileFromMetadata, timeZones } from "@/lib/account";
import { companyWorkspaces } from "@/lib/access-requests";
import { parseAccountTab } from "@/lib/account-tabs";
import { loadManagedAddress } from "@/lib/managed-address";
import type { LinkedEmail } from "./forms";
import { AccountHeader, ProfileTab, SecurityTab, WorkspacesTab } from "./view";

export const metadata = { title: "Account · Product Velocity" };

const NOTICE: Record<string, string> = {
  unlinked: "Sign-in method removed.",
  "last-method": "You cannot remove your only sign-in method. Add another one first.",
  "unlink-failed": "We could not remove that sign-in method.",
  "link-failed": "We could not start linking that account. Please try again later.",
  "bad-provider": "That sign-in method is not available.",
  "signed-out-others": "Signed out of all your other devices.",
  left: "You left the workspace.",
  "email-removed": "Address removed.",
  "email-removed-review": "Address removed. Access that came only through it now waits for the workspace admin to review.",
  "email-failed": "We could not do that. Please try again.",
  "notify-saved": "Notification address saved.",
  "last-admin": leaveMessage("PV003"),
  "leave-failed": leaveMessage(undefined),
};

/** The person's own account (docs/15 §3) in three sections (issue #831). Each section reads only what it shows. */
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ status?: string; tab?: string | string[] }> }) {
  const { status, tab: wanted } = await searchParams;
  const tab = parseAccountTab(wanted);
  const { supabase, user, memberships, active } = await requireWorkspace("/account");
  if (active.isDemoAccount) {
    return (
      <div className="page-narrow">
        <h1>Account</h1>
        <p className="notice">This is the shared read-only demo account, so its profile, email, password and sign-in methods are not available to change here. <Link href="/">Sign up</Link> for your own workspace.</p>
      </div>
    );
  }
  const managed = await loadManagedAddress(supabase);
  let body: React.ReactNode;
  if (tab === "security") {
    const [{ data: ids }, { data: emails }, { data: mfa }, { data: left, error: codesError }, { data: trusted }] = await Promise.all([
      supabase.auth.getUserIdentities(), supabase.rpc("my_emails"), supabase.auth.mfa.listFactors(), supabase.rpc("recovery_codes_left"), supabase.rpc("my_trusted_methods"),
    ]);
    body = (
      <SecurityTab
        email={user.email ?? ""}
        managed={managed}
        identities={ids?.identities ?? []}
        emails={(emails ?? []) as LinkedEmail[]}
        factors={(mfa?.totp ?? []).map((f) => ({ id: f.id, name: f.friendly_name ?? "Authenticator app" }))}
        codesLeft={codesError ? null : Number(left ?? 0)}
        hasPasskey={((trusted ?? []) as { kind: string }[]).some((t) => t.kind === "passkey")}
        recovered={status === "recovered"}
      />
    );
  } else if (tab === "workspaces") {
    body = <WorkspacesTab memberships={memberships} activeId={active.tenantId} company={(await companyWorkspaces(supabase)).map((c) => c.tenantName)} />;
  } else {
    const { data: mine } = await supabase.from("tenant_members").select("github_username").eq("tenant_id", active.tenantId).eq("user_id", user.id).maybeSingle();
    body = <ProfileTab profile={profileFromMetadata(user.user_metadata)} zones={timeZones()} githubUsername={(mine?.github_username as string | null) ?? ""} workspace={active.tenantName} />;
  }
  return (
    <div className="page-narrow account-page">
      <AccountHeader email={user.email ?? ""} managedBy={managed.workspaces} current={tab} />
      {status && NOTICE[status] && <p role="status" className="notice">{NOTICE[status]}</p>}
      {body}
    </div>
  );
}
