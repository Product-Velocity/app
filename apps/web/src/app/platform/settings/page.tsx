import { requirePlatformAdmin } from "@/lib/session";
import { formatWhen } from "@/lib/audit-log";
import { parseTab } from "@/components/settings-header";
import { ACCESS_TABS, AccessView } from "./view";

export const metadata = { title: "Access settings · Product Velocity" };

const NOTICE: Record<string, string> = {
  "default-saved": "Default access saved. It is recorded in the configuration log.",
  "admin-saved": "Access for that admin saved. It is recorded in the configuration log.",
  "admin-added": "Platform admin added.",
  "admin-removed": "Platform admin removed. Any account they were in was closed.",
  "bad-level": "Choose read & write or read-only.",
  "bad-email": "Enter a valid email address.",
  "no-such-user": "No confirmed Product Velocity account has that email. They must sign up and confirm it first.",
  self: "You cannot remove yourself.",
  failed: "That did not work. Please try again.",
};
type Admin = { user_id: string; email: string; name: string; active: boolean; access_level: string | null; effective_level: string };
type LogRow = { id: number; at: string; actor_name: string; actor_email: string; field: string; old: unknown; new: unknown };

const FIELD: Record<string, string> = { default_access_level: "Platform default access", admin_access_level: "Access of one admin", account_access_level: "Access to one account", platform_admin: "Platform admin", plan: "Plan" };
const show = (v: unknown) => (v === null || v === undefined ? "default" : String(v).replace("_", " "));

/** Access level configuration (R-111 FR-2.5): platform default, per admin, and the log of every change (FR-2.7). */
export default async function PlatformSettingsPage({ searchParams }: { searchParams: Promise<{ notice?: string; tab?: string }> }) {
  const { notice, tab } = await searchParams;
  const { supabase, user } = await requirePlatformAdmin("/platform/settings");
  const [{ data: cfg }, { data: admins }, { data: log }] = await Promise.all([
    supabase.rpc("platform_config"), supabase.rpc("platform_admin_list"), supabase.rpc("platform_config_log", { p_limit: 100 }),
  ]);
  const def = ((Array.isArray(cfg) ? cfg[0] : cfg) as { default_access_level: string } | undefined)?.default_access_level ?? "read_write";
  const people = ((admins ?? []) as Admin[]).filter((a) => a.active).map((a) => ({ id: a.user_id, name: a.name, email: a.email, level: a.access_level }));
  return (
    <AccessView
      tab={parseTab(ACCESS_TABS, tab)} defaultLevel={def} admins={people} selfId={user.id}
      log={((log ?? []) as LogRow[]).map((r) => ({ id: r.id, when: formatWhen(r.at), who: r.actor_name, email: r.actor_email, what: FIELD[r.field] ?? r.field, from: show(r.old), to: show(r.new) }))}
      notice={notice && NOTICE[notice] ? <p role="status" className={["failed", "self", "no-such-user", "bad-email", "bad-level"].includes(notice) ? "notice notice-error" : "notice"}>{NOTICE[notice]}</p> : null}
    />
  );
}
