"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/session";
import { generateInviteToken, hashInviteToken } from "@/lib/auth/invite-token";
import { parseRole } from "@/lib/roles";
import { siteUrl } from "@/lib/site-url";
import { emailConfigured } from "@/lib/email/resend";
import { emailInvitation } from "@/lib/email/send-invitation";
import { tellSignInChange } from "@/lib/auth/sign-in-change";
import { memberErrorText, type MemberRow } from "./accounts-model";

// The narrow exception to "platform admins never change members" (Ashu, 2026-11-22, docs/decisions/2026-11-22-platform-accounts-console.md):
// invite, renew or cancel an invitation, pause / resume / revoke a person, and (Ashu, 2026-12-02, docs/decisions/2026-12-02-platform-staff-access.md) change a person's role,
// Admin included. Never Approver, never a service account. The database does the checks again (recent sign-in, not read-only, the last admin) and records each action in the
// platform's own log; the account's admins are not shown it.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type MembersResult = { ok: true; rows: MemberRow[] } | { ok: false; error: string };
export type InviteResult = { ok: true; link: string; email: string; emailed: boolean; note: string | null } | { ok: false; error: string };
export type PlainResult = { ok: true } | { ok: false; error: string };

export async function loadAccountMembers(tenant: string): Promise<MembersResult> {
  const { supabase } = await requirePlatformAdmin("/platform");
  if (!UUID.test(tenant)) return { ok: false, error: "That account does not exist." };
  const { data, error } = await supabase.rpc("platform_account_members", { p_tenant: tenant });
  if (error) return { ok: false, error: memberErrorText(error.code) };
  const { data: strong } = await supabase.rpc("platform_members_two_factor", { p_tenant: tenant });
  const on = new Set(((strong ?? []) as { member_id: string }[]).map((s) => s.member_id));
  return { ok: true, rows: ((data ?? []) as MemberRow[]).map((r) => ({ ...r, two_factor: r.member_id !== null && on.has(r.member_id) })) };
}

const inviterLabel = (u: { email?: string | null; user_metadata?: Record<string, unknown> }) =>
  `${(typeof u.user_metadata?.full_name === "string" && u.user_metadata.full_name) || "Product Velocity"} (Product Velocity)`;

/** Creates the invitation; with delivery "email" it also sends it (the person confirmed in the drawer). The one-time link is always returned. */
export async function inviteMember(tenant: string, email: string, role: string, delivery: "email" | "link"): Promise<InviteResult> {
  const { supabase, user } = await requirePlatformAdmin("/platform");
  const to = email.trim().toLowerCase();
  const r = parseRole(role);
  if (!UUID.test(tenant) || !r || to.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, error: "Enter a valid email address and choose a role." };
  const token = generateInviteToken();
  const { data, error } = await supabase.rpc("platform_invite_member", { p_tenant: tenant, p_email: to, p_role: r, p_token_hash: hashInviteToken(token) });
  const made = (Array.isArray(data) ? data[0] : data) as { invitation_id: string; tenant_name: string } | undefined;
  if (error || !made) return { ok: false, error: memberErrorText(error?.code) };
  const link = `${await siteUrl()}/invite/${token}`;
  let emailed = false, note: string | null = null;
  if (delivery === "email") {
    if (!emailConfigured()) note = "Email is not set up on this deployment, so the link has to be sent by you.";
    else {
      const sent = await emailInvitation({ invitationId: made.invitation_id, tenantId: tenant, tenantName: made.tenant_name, inviter: inviterLabel(user), email: to, role: r, isApprover: false, link });
      emailed = sent.emailed; note = sent.emailed ? null : sent.note;
    }
  }
  revalidatePath("/platform");
  return { ok: true, link, email: to, emailed, note };
}

/** A new link for a pending invitation (the old one stops working), emailed or not. */
export async function renewInvitation(invitationId: string, tenant: string, delivery: "email" | "link"): Promise<InviteResult> {
  const { supabase, user } = await requirePlatformAdmin("/platform");
  if (!UUID.test(invitationId) || !UUID.test(tenant)) return { ok: false, error: "That invitation no longer exists." };
  const token = generateInviteToken();
  const { data, error } = await supabase.rpc("platform_reissue_invitation", { p_id: invitationId, p_token_hash: hashInviteToken(token) });
  const row = (Array.isArray(data) ? data[0] : data) as { email: string; role: string; tenant_id: string; tenant_name: string } | undefined;
  if (error || !row) return { ok: false, error: memberErrorText(error?.code) };
  const link = `${await siteUrl()}/invite/${token}`;
  let emailed = false, note: string | null = null;
  const role = parseRole(row.role);
  if (delivery === "email" && role) {
    if (!emailConfigured()) note = "Email is not set up on this deployment, so the link has to be sent by you.";
    else {
      const sent = await emailInvitation({ invitationId, tenantId: row.tenant_id, tenantName: row.tenant_name, inviter: inviterLabel(user), email: row.email, role, isApprover: false, link });
      emailed = sent.emailed; note = sent.emailed ? null : sent.note;
    }
  }
  revalidatePath("/platform");
  return { ok: true, link, email: row.email, emailed, note };
}

export async function cancelInvitation(invitationId: string): Promise<PlainResult> {
  const { supabase } = await requirePlatformAdmin("/platform");
  if (!UUID.test(invitationId)) return { ok: false, error: "That invitation no longer exists." };
  const { error } = await supabase.rpc("platform_cancel_invitation", { p_id: invitationId });
  if (error) return { ok: false, error: memberErrorText(error.code) };
  revalidatePath("/platform");
  return { ok: true };
}

export async function changePersonStatus(memberId: string, status: "active" | "paused" | "revoked"): Promise<PlainResult> {
  const { supabase } = await requirePlatformAdmin("/platform");
  if (!UUID.test(memberId) || !["active", "paused", "revoked"].includes(status)) return { ok: false, error: "That person no longer exists." };
  const { error } = await supabase.rpc("platform_set_member_status", { p_member: memberId, p_status: status });
  if (error) return { ok: false, error: memberErrorText(error.code) };
  revalidatePath("/platform");
  return { ok: true };
}

/** Changes a person's role in any account (Ashu, 2026-12-02). The database refuses a service account, the last admin's demotion and a stale sign-in; Approver is never touched. */
export async function changePersonRole(memberId: string, role: string): Promise<PlainResult> {
  const { supabase } = await requirePlatformAdmin("/platform");
  const r = parseRole(role);
  if (!UUID.test(memberId) || !r) return { ok: false, error: "That person or role does not exist." };
  const { error } = await supabase.rpc("platform_set_member_role", { p_member: memberId, p_role: r });
  if (error) return { ok: false, error: memberErrorText(error.code) };
  revalidatePath("/platform");
  return { ok: true };
}

/** For somebody who lost their phone and belongs to more than one workspace, which no single workspace admin may reset (Ashu, 2026-12-26). They are told by email. */
export async function resetPersonTwoFactor(memberId: string): Promise<{ ok: true; emailed: boolean } | { ok: false; error: string }> {
  const { supabase } = await requirePlatformAdmin("/platform");
  if (!UUID.test(memberId)) return { ok: false, error: "That person no longer exists." };
  const { data, error } = await supabase.rpc("platform_reset_two_factor", { p_member: memberId });
  const who = (Array.isArray(data) ? data[0] : data) as { email: string; first_name: string } | undefined;
  if (error || !who) return { ok: false, error: memberErrorText(error?.code) };
  const emailed = await tellSignInChange({ email: who.email, name: who.first_name }, "reset-by-staff");
  revalidatePath("/platform");
  return { ok: true, emailed };
}
