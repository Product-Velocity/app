import Link from "next/link";
import { withUxPrefix } from "@/lib/account-path";
import { appBrandHeaderFor, appBrandVarsFor, type AppBrandHeaderRow, type AppBrandRow } from "@/lib/brand/app-brand";
import { brandUse } from "@/lib/entitlements";
import { isPlatformAdmin, loginIsStale, requestedUx, requireWorkspace, strongSignInDue } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/roles";
import { DatePrefs } from "@/components/date-prefs";
import { profileFromMetadata } from "@/lib/account";
import { loadManagedAddress } from "@/lib/managed-address";
import { AppHeader } from "@/components/app-header";
import { UxVersionProvider } from "@/components/ux-version";
import { SupabaseWorkspaceProvider } from "@/features/workspace/provider";
import { canEditItems } from "@pv/domain";
import { PlatformBanner } from "@/components/platform-banner";
import { DemoBanner } from "@/components/demo-banner";
import { StrongSignInNotice } from "@/components/strong-sign-in-notice";
import { PasskeyPrompt } from "@/components/passkey-prompt";
import { signedInRecently } from "@/lib/account";
import { LoadErrorNotice } from "@/components/load-error";
import { PerfTracker } from "@/components/perf-tracker";
import { LastLocationTracker, UserPrefsProvider } from "@/components/user-prefs";
import { followedFromMetadata, lastLocationFromMetadata, panelWidthFromMetadata, textSizeFromMetadata } from "@/lib/user-prefs";
import { FollowProvider } from "@/features/phone/follow";
import { saveFollowed } from "./prefs-actions";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const [{ supabase, user, memberships, active }, uxVersion] = await Promise.all([
    requireWorkspace("/portfolio"),
    requestedUx(),
  ]);
  const staleLogin = !active.platform && loginIsStale(active.lastLoginAt);
  const adminOpensRequests = active.role === "admin" && !active.platform;
  // one batch: the header's counts used to be read after this one, one after the other
  const [{ data: projects }, platformAdmin, { data: brandData }, brandPlan, requestedRes, decisionsRes, managed] = await Promise.all([
    supabase.from("projects").select("id, name").eq("tenant_id", active.tenantId).order("name"),
    isPlatformAdmin(supabase),
    supabase.from("workspace_brand").select("status, use_in_app, primary_color, accent_color, display_name, logo_path, public_token").eq("tenant_id", active.tenantId).maybeSingle(),
    brandUse(supabase, active.tenantId),
    // admins are alerted in the app when people have asked to join (FR-2.2); the email goes out when the request is made
    adminOpensRequests
      ? supabase.from("tenant_members").select("id", { count: "exact", head: true }).eq("tenant_id", active.tenantId).eq("status", "requested")
      : Promise.resolve(null),
    // gate requests waiting for a decision: the number on the Decisions tab (fast count on the open-request index)
    supabase.from("gate_reviews").select("id", { count: "exact", head: true }).eq("tenant_id", active.tenantId).eq("kind", "decision").is("decided_at", null).is("withdrawn_at", null),
    loadManagedAddress(supabase),
    // last login is per account (R-111): opening an account records it, at most once a minute
    staleLogin ? supabase.rpc("touch_membership_login", { p_tenant: active.tenantId }) : Promise.resolve(null),
  ]);
  const brandAllowed = brandPlan.app; // the plan lets this workspace use its brand in the interface
  const brandVars = appBrandVarsFor((brandData as AppBrandRow | null) ?? null, brandAllowed);
  const brandHeader = appBrandHeaderFor((brandData as AppBrandHeaderRow | null) ?? null, brandAllowed, active.tenantName);
  const requested = requestedRes?.count ?? 0;
  const decisionsWaiting = decisionsRes.count ?? 0;
  const shellStyle: React.CSSProperties = {
    zoom: textSizeFromMetadata(user.user_metadata) / 100,
    ["--text-zoom" as string]: textSizeFromMetadata(user.user_metadata) / 100,
    ...brandVars,
  };
  const strongDue = active.isDemoAccount ? null : await strongSignInDue(); // already read with the session
  return (
    <UxVersionProvider version={uxVersion}>
    <SupabaseWorkspaceProvider key={active.tenantId} tenantId={active.tenantId} userId={user.id} projects={(projects ?? []) as { id: string; name: string }[]} canEdit={canEditItems(active.role)} canAdmin={active.role === "admin"} isDemo={active.isDemoAccount}>
    <UserPrefsProvider panelWidth={panelWidthFromMetadata(user.user_metadata)}>
    <FollowProvider initial={followedFromMetadata(user.user_metadata, active.tenantId)} save={saveFollowed}>
    <PerfTracker />
    <LastLocationTracker initial={lastLocationFromMetadata(user.user_metadata, active.tenantId)} />
    <DatePrefs format={profileFromMetadata(user.user_metadata).dateFormat} />
    <div className="shell" data-ux={uxVersion} style={shellStyle}>
      <AppHeader
        tenantName={active.tenantName}
        brand={brandHeader}
        accounts={memberships.map((m) => ({ tenantId: m.tenantId, tenantName: m.tenantName, lastLoginAt: m.lastLoginAt }))}
        activeTenantId={active.tenantId}
        isPlatformAdmin={platformAdmin}
        canCreateWorkspace={!active.isDemoAccount && managed.workspaces.length === 0}
        email={user.email ?? ""}
        roleLabel={active.platform ? "Platform admin" : ROLE_LABEL[active.role]}
        isApprover={active.isApprover}
        decisionsWaiting={decisionsWaiting}
        textSize={textSizeFromMetadata(user.user_metadata)}
        showTrash={canEditItems(active.role)}
        showAudit={active.role === "admin" || !!active.platform}
        isAdmin={active.role === "admin" && !active.platform}
        isDemo={active.isDemoAccount}
      />
      <LoadErrorNotice />
      {active.platform && <PlatformBanner platform={active.platform} accountName={active.tenantName} />}
      {active.isDemoAccount && <DemoBanner />}
      {strongDue && <StrongSignInNotice dueAt={strongDue} ux={uxVersion} />}
      {!strongDue && !active.platform && !active.isDemoAccount && <PasskeyPrompt fresh={signedInRecently(user.last_sign_in_at)} />}
      {requested > 0 && (
        <div className="notice-box" role="status">
          <Link href={withUxPrefix("/settings/members?status=requested", uxVersion)}>
            {requested === 1 ? "1 person has asked to join" : `${requested} people have asked to join`} {active.tenantName}. Review {requested === 1 ? "the request" : "the requests"}.
          </Link>
        </div>
      )}
      <main className="content">{children}</main>
    </div>
    </FollowProvider>
    </UserPrefsProvider>
    </SupabaseWorkspaceProvider>
    </UxVersionProvider>
  );
}
