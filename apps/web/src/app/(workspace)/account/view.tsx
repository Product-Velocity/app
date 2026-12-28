import type { ReactNode } from "react";
import Link from "next/link";
import { ACCOUNT_TABS, accountTabHref, type AccountTab } from "@/lib/account-tabs";
import { canUnlink, LINKABLE, PROVIDER_LABEL, type Profile } from "@/lib/account";
import type { ManagedAddress } from "@/lib/managed-address";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { Passkeys } from "../settings/security/passkeys";
import { TwoFactor } from "../settings/security/two-factor";
import { switchTenant } from "../actions";
import { leaveWorkspace, linkProvider, signOutSessions, unlinkProvider } from "./actions";
import { EmailForm, GithubUsernameForm, LeaveButton, LinkedEmails, PasswordForm, ProfileForm, type LinkedEmail } from "./forms";
import { SettingRow } from "@/components/setting-row";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function AccountHeader({ email, managedBy, current }: { email: string; managedBy: string[]; current: AccountTab }) {
  return (
    <>
      <section className="status-header" aria-label="Your account">
        <h1>Account</h1>
        <span className="muted">{email}</span>
        {managedBy.length > 0 && <span className="pill tone-neutral">Managed by {managedBy.join(", ")}</span>}
      </section>
      <nav aria-label="Account sections" className="sub-tabs">
        {ACCOUNT_TABS.map((t) => (
          <Link key={t.id} href={accountTabHref(t.id)} className={current === t.id ? "sub-tab sub-tab-active" : "sub-tab"} aria-current={current === t.id ? "page" : undefined}>{t.label}</Link>
        ))}
      </nav>
    </>
  );
}

export function ProfileTab({ profile, zones, githubUsername, workspace }: { profile: Profile; zones: string[]; githubUsername: string; workspace: string }) {
  return (
    <>
      <section className="card stack" aria-labelledby="acc-profile"><h2 id="acc-profile">Profile</h2><ProfileForm profile={profile} zones={zones} /></section>
      <section className="card stack" aria-labelledby="acc-matched">
        <h2 id="acc-matched">Matched accounts</h2>
        <SettingRow title="GitHub" value={githubUsername ? `@${githubUsername}` : <span className="muted">Not set</span>} action={githubUsername ? "Change" : "Add"}>
          <GithubUsernameForm current={githubUsername} workspace={workspace} />
        </SettingRow>
      </section>
    </>
  );
}

type Identity = { provider: string; identity_id?: string };

export function SecurityTab({ email, managed, identities, emails, factors, codesLeft, hasPasskey, recovered, passkeys = <Passkeys /> }: {
  email: string; managed: ManagedAddress; identities: Identity[]; emails: LinkedEmail[];
  factors: { id: string; name: string }[]; codesLeft: number | null; hasPasskey: boolean; recovered: boolean;
  /** the test page has no sign-in service, so it passes its own */ passkeys?: ReactNode;
}) {
  const hasPassword = identities.some((i) => i.provider === "email");
  const others = emails.filter((e) => !e.is_sign_in);
  const who = managed.workspaces.join(", ");
  return (
    <>
      {recovered && factors.length === 0 && (
        <p className="notice" role="status">
          <strong>You are back in.</strong> Set up your new authenticator app below; you get a new set of recovery codes with it. If you lost a
          phone that had a passkey, remove that passkey too.
        </p>
      )}
      <section className="card stack" aria-labelledby="acc-how">
        <h2 id="acc-how">How you sign in</h2>
        <div className="setting-rows">
          {managed.locked ? (
            <SettingRow title="Email address" value={<>{email}<span className="hint setting-note">Managed by {who}. Need a different address? Ask a workspace admin.</span></>} />
          ) : (
            <SettingRow title="Email address" value={<>{email}{managed.until && <span className="hint setting-note">Your admin allowed one change, until {day(managed.until)}.</span>}</>} action="Change">
              <EmailForm hasPassword={hasPassword} />
            </SettingRow>
          )}
          <SettingRow title="Password" value={hasPassword ? "Set" : <span className="muted">Not set</span>} action={hasPassword ? "Change" : "Set"}><PasswordForm hasPassword={hasPassword} /></SettingRow>
          {LINKABLE.map((p) => {
            const on = identities.some((i) => i.provider === p);
            const removable = canUnlink(identities as Parameters<typeof canUnlink>[0], p);
            return (
              <SettingRow key={p} title={PROVIDER_LABEL[p] ?? p} value={on ? <>Connected{!removable && <span className="hint setting-note">It is your only sign-in method. Add another one to remove it.</span>}</> : <span className="muted">Not connected</span>}>
                <form action={on ? unlinkProvider : linkProvider}>
                  <input type="hidden" name="provider" value={p} />
                  <button className={on ? "btn btn-danger-quiet" : "btn"} type="submit" disabled={on && !removable} aria-label={`${on ? "Remove" : "Connect"} ${PROVIDER_LABEL[p] ?? p}`}>{on ? "Remove" : "Connect"}</button>
                </form>
              </SettingRow>
            );
          })}
          <SettingRow title="Other addresses" value={others.length > 0 ? others.map((e) => `${e.email}${e.verified ? "" : " (not verified yet)"}`).join(", ") : <span className="muted">None</span>} action="Manage" startOpen={others.some((e) => !e.verified)}>
            <LinkedEmails emails={emails} managedDomains={managed.workspaces.length > 0 ? managed.domains : undefined} />
          </SettingRow>
        </div>
      </section>
      <section className="card stack" aria-labelledby="acc-passkeys"><h2 id="acc-passkeys">Passkeys</h2>{passkeys}</section>
      <section className="card stack" aria-labelledby="acc-two-factor"><h2 id="acc-two-factor">Two-factor sign-in</h2><TwoFactor hasPasskey={hasPasskey} factors={factors} codesLeft={codesLeft} /></section>
      <section className="card stack" aria-labelledby="acc-sessions">
        <h2 id="acc-sessions">Where you are signed in</h2>
        <p className="muted">You are signed in on this device. Both buttons also disconnect your AI assistants; you connect them again from the assistant.</p>
        <div className="row-form">
          <form action={signOutSessions}><input type="hidden" name="scope" value="others" /><button className="btn" type="submit">Sign out other devices</button></form>
          <form action={signOutSessions}><input type="hidden" name="scope" value="global" /><button className="btn btn-danger-quiet" type="submit">Sign out everywhere</button></form>
        </div>
      </section>
    </>
  );
}

export function WorkspacesTab({ memberships, activeId, company }: { memberships: { tenantId: string; tenantName: string; role: Role; isApprover: boolean }[]; activeId: string; company: string[] }) {
  return (
    <section className="card stack" aria-labelledby="acc-workspaces">
      <h2 id="acc-workspaces">Your workspaces</h2>
      <div className="setting-rows">
        {memberships.map((m) => (
          <SettingRow key={m.tenantId} title={m.tenantName} value={<>{ROLE_LABEL[m.role]}{m.isApprover ? " · Approver" : ""}{m.tenantId === activeId && <> <span className="pill tone-neutral">Current</span></>}</>}>
            <div className="setting-buttons">
              {m.tenantId !== activeId && <form action={switchTenant}><input type="hidden" name="tenantId" value={m.tenantId} /><button className="btn" type="submit" aria-label={`Open ${m.tenantName}`}>Open</button></form>}
              <form action={leaveWorkspace}><input type="hidden" name="tenant_id" value={m.tenantId} /><LeaveButton name={m.tenantName} /></form>
            </div>
          </SettingRow>
        ))}
      </div>
      <p className="muted">Leaving keeps the work you did there. The last admin of a workspace cannot leave.</p>
      {company.length > 0 && <p className="notice">Your company also has <strong>{company.join(", ")}</strong> on Product Velocity. <Link href="/join">Join</Link></p>}
    </section>
  );
}
