import { requireWorkspace } from "@/lib/session";
import { mcpEnabled } from "@/lib/mcp/auth";
import { siteUrl } from "@/lib/site-url";
import { parseTab } from "@/components/settings-header";
import { AiHeader, aiTabs, ConnectionsTab, ConnectTab, RulesTab, type ConnectionView } from "./view";

export const metadata = { title: "Connect an AI assistant · Product Velocity" };

const NOTICE: Record<string, string> = {
  "switched-on": "AI assistants are switched on for this workspace.",
  "switched-off": "AI assistants are switched off for this workspace. Every connection stops working on its next call.",
  "single-on": "AI assistants may now be used in this workspace only on their own. A connection that also covers other workspaces stops working here on its next call.",
  "single-off": "AI assistants may be used in this workspace together with other workspaces again.",
  revoked: "Connection revoked. The assistant's next call will be refused.",
  "already-revoked": "That connection was already revoked.",
  "not-admin": "Only workspace admins can do that.",
  failed: "That did not work. Please try again.",
  "needs-migration": "The database behind this deployment has not had the Claude migrations applied yet (0043, and 0058 for the \"only on its own\" setting), so that cannot be saved. Apply them (docs/11-ENVIRONMENTS.md) and try again.",
};

type Conn = {
  id: string;
  tenant_id: string;
  user_id: string;
  client_id: string;
  client_name: string;
  created_at: string;
  last_used_at: string | null;
  call_count: number;
  revoked_at: string | null;
};

/** Connect an AI assistant (docs/20 FR-1, docs/27): three sections (issue #833): setup steps, this person's connections with Revoke, and for admins the workspace rules. */
export default async function ConnectClaudePage({ searchParams }: { searchParams: Promise<{ status?: string; tab?: string }> }) {
  const q = await searchParams;
  const { status } = q;
  const { supabase, user, memberships, active } = await requireWorkspace("/settings/claude");
  const isAdmin = active.role === "admin";
  const url = `${await siteUrl()}/mcp`;

  let { data: tenant, error: tenantError } = await supabase.from("tenants").select("claude_enabled, claude_single_only").eq("id", active.tenantId).single();
  let hasSingleOnly = !tenantError;
  if (tenantError) ({ data: tenant, error: tenantError } = (await supabase.from("tenants").select("claude_enabled").eq("id", active.tenantId).single()) as never); // before migration 0058
  const notMigrated = Boolean(tenantError);
  const enabled = Boolean(tenant?.claude_enabled);
  const singleOnly = Boolean((tenant as { claude_single_only?: boolean } | null)?.claude_single_only);
  hasSingleOnly = hasSingleOnly && !notMigrated;

  // RLS: a person sees their own connections; an admin also sees everyone's in the workspaces they administer (no content)
  const { data: rows } = await supabase
    .from("mcp_connections")
    .select("id, tenant_id, user_id, client_id, client_name, created_at, last_used_at, call_count, revoked_at")
    .order("created_at", { ascending: false });
  const all = (rows ?? []) as Conn[];
  const workspaceName = (id: string) => memberships.find((m) => m.tenantId === id)?.tenantName ?? "Workspace";
  const mine = all.filter((c) => c.user_id === user.id && !c.revoked_at);
  const others = all.filter((c) => c.tenant_id === active.tenantId && c.user_id !== user.id && !c.revoked_at);

  let people = new Map<string, string>();
  let usage = { items: 0, bytes: 0, calls: 0 };
  let limits = { items: 1000, mb: 100 };
  if (isAdmin) {
    const { data: dir } = await supabase.rpc("tenant_directory", { p_tenant: active.tenantId });
    people = new Map((dir ?? []).map((p: { user_id: string; email: string }) => [p.user_id, p.email]));
    const own = await supabase.rpc("mcp_limits_for", { p_tenant: active.tenantId }); // this workspace's own limit (migration 20261124200701)
    const l = own.error ? (await supabase.rpc("mcp_limits")).data : own.data;
    if (l) limits = { items: Number(l.workspace_items_per_day), mb: Math.round(Number(l.workspace_bytes_per_day) / (1024 * 1024)) };
    const today = new Date().toISOString().slice(0, 10);
    const { data: u } = await supabase.from("ai_usage").select("calls, items_written, bytes_uploaded").eq("tenant_id", active.tenantId).eq("day", today);
    for (const r of u ?? []) usage = { items: usage.items + r.items_written, bytes: usage.bytes + Number(r.bytes_uploaded), calls: usage.calls + r.calls };
  }

  const tab = parseTab(aiTabs(isAdmin), q.tab);
  const view = (c: Conn, who: string): ConnectionView => ({ id: c.id, clientId: c.client_id, clientName: c.client_name, who, createdAt: c.created_at, lastUsedAt: c.last_used_at, calls: c.call_count });
  return (
    <div className="page-narrow settings-page">
      <AiHeader enabled={enabled} notMigrated={notMigrated} count={mine.length} isAdmin={isAdmin} current={tab} />
      {status && NOTICE[status] && <p role="status" className="notice">{NOTICE[status]}</p>}
      {!mcpEnabled() && (
        <p role="status" className="notice">AI assistant connections are not available on this deployment yet. The connector URL will work once they are switched on.</p>
      )}
      {notMigrated && (
        <p role="alert" className="notice">This deployment&rsquo;s database has not had migration 0043 applied yet, so the assistant switch and connections are not available. Apply the migration (docs/11-ENVIRONMENTS.md).</p>
      )}
      {tab === "connect" && <ConnectTab url={url} tenantName={active.tenantName} role={active.role} enabled={enabled || notMigrated} isAdmin={isAdmin} />}
      {tab === "connections" && <ConnectionsTab rows={mine.map((c) => view(c, workspaceName(c.tenant_id)))} />}
      {tab === "rules" && (
        <RulesTab
          tenantName={active.tenantName} enabled={enabled} singleOnly={singleOnly} notMigrated={notMigrated} hasSingleOnly={hasSingleOnly}
          usage={{ items: usage.items, itemLimit: limits.items, mb: Math.round(usage.bytes / (1024 * 1024)), mbLimit: limits.mb, calls: usage.calls }}
          others={others.map((c) => view(c, people.get(c.user_id) ?? "Former member"))}
        />
      )}
    </div>
  );
}
