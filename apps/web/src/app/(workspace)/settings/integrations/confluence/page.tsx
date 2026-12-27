import { atlassianConfig } from "@/lib/atlassian/oauth";
import { keyRing } from "@/lib/atlassian/token-crypto";
import { requireWorkspace } from "@/lib/session";
import { ResultBox } from "./confluence-buttons";
import { ConfluenceView } from "./view";

export const metadata = { title: "Confluence · Product Velocity" };

const NOTICE: Record<string, string> = {
  connected: "Confluence is connected.",
  disconnected: "Confluence was disconnected. The saved sign-in was deleted. Jira was not touched. You can also remove Product Velocity under connected apps in your Atlassian account.",
  "bad-link": "That link is no longer valid or belongs to someone else. Start the connection again.",
  "not-admin": "Only workspace admins can connect Confluence.",
  "not-configured": "Confluence is not set up for this deployment: the platform owner has to set the Atlassian app variables.",
  denied: "Atlassian did not give access. Nothing was connected.",
  error: "Something went wrong while connecting. Nothing was changed; try again.",
  "no-site": "The sign-in did not reach a Confluence site. Choose a site that has Confluence, and allow every permission asked for.",
  "not-connected": "Confluence is not connected yet.",
};
const PROBLEMS = new Set(["bad-link", "not-admin", "not-configured", "denied", "error", "no-site", "not-connected"]);
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

type Row = { id: string; sites: { id: string; name: string; url: string }[]; scopes: string; state: "connected" | "reconnect_needed" | "disconnected"; created_at: string; state_changed_at: string };

export default async function ConfluenceSettingsPage({ searchParams }: { searchParams: Promise<{ status?: string; test?: string; n?: string; why?: string }> }) {
  const { status, test, n, why } = await searchParams;
  const { supabase, active } = await requireWorkspace("/settings/integrations/confluence");
  const canAdmin = active.role === "admin" && !active.platform;
  const configured = Boolean(atlassianConfig() && keyRing());
  const { data } = await supabase.from("confluence_connections").select("id, sites, scopes, state, created_at, state_changed_at").eq("tenant_id", active.tenantId).neq("state", "disconnected").order("created_at", { ascending: false }).limit(1);
  const c = ((data ?? []) as Row[])[0] ?? null;

  const outcome = test === "ok" ? <ResultBox kind="ok">✓ The test worked: Confluence answered with {n ?? "0"} space{n === "1" ? "" : "s"}. Publishing and reading pages can use this connection.</ResultBox>
    : test === "fail" ? <ResultBox kind="fail">✗ The test failed. {why}</ResultBox>
    : status && NOTICE[status] ? <ResultBox kind={PROBLEMS.has(status) ? "fail" : "ok"}>{PROBLEMS.has(status) ? "✗ " : "✓ "}{NOTICE[status]}</ResultBox> : null;
  return <ConfluenceView connection={c && { id: c.id, sites: c.sites.map((s) => s.name), scopes: c.scopes, state: c.state === "connected" ? "connected" : "reconnect_needed", since: date(c.created_at) }} canAdmin={canAdmin} configured={configured} outcome={outcome} />;
}
