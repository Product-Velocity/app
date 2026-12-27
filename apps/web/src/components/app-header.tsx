import { AccountMenu } from "./account-menu";
import { HelpLink } from "./help-link";
import { TextSizeControl } from "./text-size-control";
import { BrandLogo } from "./brand-logo";
import { HeaderTabs } from "./header-tabs";
import { ScopeSwitcher } from "@/features/workspace/scope-switcher";
import { AccountSwitcher, type SwitcherAccount } from "./account-switcher";
import { NotificationsBell } from "@/features/notifications/notifications-bell";
import { PhoneNav } from "./phone-nav";
import { VersionUpdateBanner } from "./version-status";
type Props = {
  tenantName: string;
  /** The company brand for this workspace (issue #750): its name and logo replace the Product Velocity logo in the bar. */
  brand?: { name: string; logoPath: string | null } | null;
  /** The accounts the person can open; more than one (or a platform role) turns the name into the account switcher. */
  accounts?: SwitcherAccount[];
  activeTenantId?: string;
  isPlatformAdmin?: boolean;
  /** May start another workspace: not in the demo, and not with an address their company manages (issue #831). */
  canCreateWorkspace?: boolean;
  email: string;
  roleLabel: string;
  isApprover: boolean;
  /** Saved text size in percent; 100 when left out. */
  textSize?: number;
  /** Tab to mark as the current one; when left out it follows the address of the page. */
  current?: "grid" | "gantt" | "cards" | "leadership" | "attention" | "decisions" | "reports";
  /** Gate requests waiting for a decision, shown on the Decisions tab. */
  decisionsWaiting?: number;
  /** Creators and admins get a link to the Trash in the account menu. */
  showTrash?: boolean;
  /** Admins (and platform admins inside the account) get the Audit log link. */
  showAudit?: boolean;
  /** Human admins of this workspace get the "Workspace admin" section of the account menu. */
  isAdmin?: boolean;
  /** The fixed, shared read-only demo account (issue #559): hides Account, Incoming issues and Connect an AI assistant from the menu. */
  isDemo?: boolean;
};

/** Top bar following prototype boards 20 and 1: logo, workspace and scope, tabs, then the notifications and help icons beside the account menu. */
export function AppHeader({ tenantName, brand, accounts, activeTenantId, isPlatformAdmin, canCreateWorkspace, email, roleLabel, isApprover, textSize, current, decisionsWaiting, showTrash, showAudit, isAdmin, isDemo }: Props) {
  return (
    <header className="topbar">
      <span className="brand-lockup">
        {brand ? (
          <span className="brand-logo" style={{ gap: 10 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {brand.logoPath && <img src={brand.logoPath} alt="" style={{ display: "block", height: 28, width: "auto", maxWidth: 120, objectFit: "contain" }} />}
            <span className="brand-name" style={{ fontSize: 14 }}>{brand.name}</span>
          </span>
        ) : <BrandLogo />}
      </span>

      <div className="scope">
        <span className="scope-emblem" aria-hidden="true" />
        {activeTenantId && accounts ? (
          <AccountSwitcher accounts={accounts} activeId={activeTenantId} activeName={tenantName} isPlatformAdmin={!!isPlatformAdmin} canCreate={!!canCreateWorkspace} />
        ) : (
          <span className="scope-plain-name">{tenantName}</span>
        )}
        <span className="scope-slash" aria-hidden="true">/</span>
        <ScopeSwitcher />
      </div>

      <HeaderTabs current={current} accountId={activeTenantId} waiting={decisionsWaiting} />

      <div className="topbar-actions">
        <TextSizeControl initial={textSize} />
        <VersionUpdateBanner />
        {activeTenantId ? <NotificationsBell tenantId={activeTenantId} /> : null}
        <HelpLink />
        <AccountMenu email={email} roleLabel={roleLabel} isApprover={isApprover} showTrash={showTrash} showAudit={showAudit} isAdmin={isAdmin} isPlatformAdmin={isPlatformAdmin} isDemo={isDemo} />
      </div>
      <PhoneNav accountId={activeTenantId} waiting={decisionsWaiting} />
    </header>
  );
}
