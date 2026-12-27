"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireWorkspace } from "@/lib/session";

const PATH = "/settings/claude";
const back = (status: string, tab: "connections" | "rules" = "rules"): never => redirect(`${PATH}?tab=${tab}&status=${status}`);

/** Workspace admins switch Claude on or off for the whole workspace. RLS allows admins only; the change is audited. */
export async function setClaudeEnabled(formData: FormData) {
  const { supabase, active } = await requireWorkspace(PATH);
  if (active.role !== "admin") return back("not-admin");
  const enabled = formData.get("enabled") === "on";
  const { error } = await supabase.from("tenants").update({ claude_enabled: enabled }).eq("id", active.tenantId);
  if (error) return back(error.code === "42703" || error.code === "PGRST204" ? "needs-migration" : "failed");
  revalidatePath(PATH);
  return back(enabled ? "switched-on" : "switched-off");
}

/** Workspace admins may forbid Claude from being used in this workspace together with others (R-115): it then works here only on its own. */
export async function setClaudeSingleOnly(formData: FormData) {
  const { supabase, active } = await requireWorkspace(PATH);
  if (active.role !== "admin") return back("not-admin");
  const only = formData.get("single_only") === "on";
  const { error } = await supabase.from("tenants").update({ claude_single_only: only }).eq("id", active.tenantId);
  if (error) return back(error.code === "42703" || error.code === "PGRST204" ? "needs-migration" : "failed");
  revalidatePath(PATH);
  return back(only ? "single-on" : "single-off");
}

/** Revokes a connection. The next call from Claude is refused; the person's own revoke also ends the OAuth grant. */
export async function revokeConnection(formData: FormData) {
  const { supabase, user } = await requireWorkspace(PATH);
  const id = String(formData.get("id") ?? "");
  const clientId = String(formData.get("client_id") ?? "");
  const own = formData.get("own") === "1";
  const tab = own ? "connections" : "rules";
  const { data, error } = await supabase.rpc("mcp_revoke", { p_id: id });
  if (error) return back("failed", tab);
  if (data && own && clientId) {
    // One approval can cover several workspaces: the OAuth grant ends only when the last of them is revoked. Our own check already
    // refuses the revoked workspace on the next call; a failure here is not shown.
    const { count } = await supabase.from("mcp_connections").select("id", { count: "exact", head: true }).eq("client_id", clientId).eq("user_id", user.id).is("revoked_at", null);
    if (!count) await supabase.auth.oauth.revokeGrant({ clientId }).catch(() => undefined);
  }
  revalidatePath(PATH);
  return back(data ? "revoked" : "already-revoked", tab);
}
