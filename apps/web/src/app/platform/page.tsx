import { requirePlatformAdmin } from "@/lib/session";
import { emailConfigured } from "@/lib/email/resend";
import type { AccountRow } from "./accounts-model";
import { AccountsGrid } from "./accounts-grid";

export const metadata = { title: "All accounts · Product Velocity" };

const NOTICE: Record<string, string> = {
  reauth: "To enter an account with write access, sign in again first (a sign-in within the last 15 minutes is required).",
  "enter-failed": "We could not enter that account.",
  "bad-account": "That account does not exist.",
  left: "You left the account.",
  "account-restricted": "That account is now read-only for platform admins. The change is in its audit log.",
  "account-unrestricted": "The read-only restriction on that account was removed. The change is in its audit log.",
  "account-paused": "Account paused. Its members cannot open it until you resume it. The change is in its audit log and the configuration log.",
  "account-resumed": "Account resumed. Its members have their access back.",
  "claude-limit-set": "Claude's daily item limit for this account is saved. It is in the configuration log and the account's audit log.",
  "claude-limit-default": "This account is back on the default daily Claude item limit.",
  "claude-limit-bad": "The daily item limit must be a whole number from 1 to 100000.",
  "plan-saved": "Plan saved.",
  "bad-plan": "Choose one of the listed plans.",
  deleted: "Account deleted. This is recorded in the configuration log.",
  "delete-name": "The name you typed does not match, so nothing was deleted.",
  failed: "That did not work. Please try again.",
};

/** All accounts console (R-111 FR-2.2, v2 2026-11-22): one AG Grid row per account (usage, people, AI agents, integrations) with search, filters, pause, enter and a members drawer. */
export default async function PlatformAccountsPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { notice } = await searchParams;
  const { supabase } = await requirePlatformAdmin("/platform");
  const { data: cfg } = await supabase.rpc("platform_config");
  const defaults = (Array.isArray(cfg) ? cfg[0] : cfg) as { default_access_level: string } | undefined;
  const { data } = await supabase.rpc("platform_accounts", { p_search: null, p_limit: 2000 });
  const rows = (data ?? []) as AccountRow[];
  const { data: planData } = await supabase.rpc("platform_plans");
  const plans = ((planData ?? []) as { name: string; retired: boolean }[]).filter((p) => !p.retired).map((p) => p.name);
  return (
    <div className="page-wide">
      <h1>All accounts</h1>
      <p className="muted">
        Default access when you enter an account: <strong data-testid="default-level">{defaults?.default_access_level === "read_only" ? "read-only" : "read & write"}</strong>
        . Entering an account is logged in that account&rsquo;s audit log, and a banner stays on screen while you are inside.
      </p>
      {notice && NOTICE[notice] && (
        <p role="status" className={notice === "reauth" || notice === "failed" || notice === "enter-failed" || notice === "delete-name" ? "notice notice-error" : "notice"}>{NOTICE[notice]}</p>
      )}
      {notice === "reauth" && (
        <form action="/auth/sign-out" method="post">
          <input type="hidden" name="next" value="/sign-in?next=%2Fplatform" />
          <button className="btn btn-primary" type="submit">Sign out and sign in again</button>
        </form>
      )}
      <AccountsGrid rows={rows} plans={plans} emailEnabled={emailConfigured()} />
    </div>
  );
}
