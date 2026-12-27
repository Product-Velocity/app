"use server";

import { createHash, randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient as createPlainClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { canUnlink, LINKABLE, signedInRecently, validateProfile } from "@/lib/account";
import { checkPassword } from "@/lib/password";
import { githubUsernameMessage } from "@/lib/github-username";
import { loadMemberships, requireUser, requireWorkspace } from "@/lib/session";
import { siteUrl } from "@/lib/site-url";
import { supabaseEnv } from "@/lib/supabase/env";
import { emailConfigured } from "@/lib/email/resend";
import { tellMe } from "@/lib/auth/sign-in-change";
import { sendLogged } from "@/lib/email/send";
import { loadEmailOverride } from "@/lib/email/override";
import { buildLinkCodeEmail } from "@/lib/email/access";
import { notifyAdminsOfRequests } from "@/lib/access-requests";
import { firstNameOfUser } from "@/lib/founder-rules";
import { accountTabHref } from "@/lib/account-tabs";
import { loadManagedAddress } from "@/lib/managed-address";

export type FormState = { ok?: string; error?: string } | null;
const PATH = "/account";
const SECURITY = accountTabHref("security");
const security = (status: string) => accountTabHref("security", status);
const workspaces = (status: string) => accountTabHref("workspaces", status);
const DEMO_ERROR = "This is the shared read-only demo account.";

/** The shared demo account (issue #559) cannot change its own profile, email, password or sign-in methods. */
async function isDemoAccount(supabase: SupabaseClient, user: User): Promise<boolean> {
  const memberships = await loadMemberships(supabase, user.id);
  return memberships.some((m) => m.isDemoAccount);
}

/**
 * Changing an email or a password asks for the current password. A person who only signs in with Google or GitHub has none, so they
 * need to have signed in within the last 15 minutes instead.
 */
async function reauthenticate(supabase: SupabaseClient, user: User, password: string): Promise<string | null> {
  const hasPassword = (user.identities ?? []).some((i) => i.provider === "email");
  if (hasPassword) {
    if (!password) return "Enter your current password.";
    // on a separate client: signing in on the person's own client would replace their finished two-factor session with a password-only one
    const { url, anonKey } = supabaseEnv();
    const check = createPlainClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { error } = await check.auth.signInWithPassword({ email: user.email ?? "", password });
    if (!error) await check.auth.signOut({ scope: "local" }); // only the session this check opened
    return error ? "That is not your current password." : null;
  }
  return signedInRecently(user.last_sign_in_at) ? null : "For your safety, sign out and sign in again, then try this within 15 minutes.";
}

/** The person's own GitHub username in the active workspace: it matches them with the assignees of GitHub issues. Checked again by the database. */
export async function saveGithubUsername(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user, active } = await requireWorkspace(PATH);
  const value = String(form.get("github_username") ?? "");
  const { error } = await supabase.rpc("set_github_username", { p_tenant: active.tenantId, p_user: user.id, p_username: value });
  if (error) return { error: githubUsernameMessage(error.code) };
  revalidatePath(PATH);
  return { ok: value.trim() ? "Saved." : "Removed." };
}

export async function saveProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser(PATH);
  if (await isDemoAccount(supabase, user)) return { error: DEMO_ERROR };
  const v = validateProfile({ fullName: form.get("full_name"), language: form.get("language"), timeZone: form.get("time_zone"), dateFormat: form.get("date_format") });
  if (!v.ok) return { error: v.error };
  const { error } = await supabase.auth.updateUser({ data: { full_name: v.profile.fullName, language: v.profile.language, time_zone: v.profile.timeZone, date_format: v.profile.dateFormat } });
  if (error) return { error: "We could not save your profile. Please try again." };
  revalidatePath(PATH);
  return { ok: "Saved." };
}

export async function changeEmail(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser(PATH);
  if (await isDemoAccount(supabase, user)) return { error: DEMO_ERROR };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  if (email === (user.email ?? "").toLowerCase()) return { error: "That is already your email address." };
  // the database refuses it too (PV045), whoever calls the sign-in service; this only says why
  const managed = await loadManagedAddress(supabase);
  if (managed.locked) return { error: `${managed.workspaces.join(", ")} manages your address. Ask a workspace admin to allow a change.` };
  const why = await reauthenticate(supabase, user, String(form.get("current_password") ?? ""));
  if (why) return { error: why };
  const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${await siteUrl()}/auth/callback?next=${encodeURIComponent(SECURITY)}` });
  if (error) return { error: "We could not start the change. The address may already be in use." };
  return { ok: `We sent a confirmation link to ${email}. Your email changes when you open it.` };
}

export async function changePassword(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser(PATH);
  if (await isDemoAccount(supabase, user)) return { error: DEMO_ERROR };
  const next = String(form.get("new_password") ?? "");
  const check = checkPassword(next, { email: user.email ?? undefined });
  if (!check.ok) return { error: "The new password is too weak: " + check.requirements.filter((r) => !r.met).map((r) => r.label).join("; ") + "." };
  const why = await reauthenticate(supabase, user, String(form.get("current_password") ?? ""));
  if (why) return { error: why };
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) return { error: "We could not change your password. Please try again." };
  await tellMe(user, "password-changed");
  return { ok: "Password changed." };
}

export async function linkProvider(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser(PATH);
  if (await isDemoAccount(supabase, user)) redirect(security("bad-provider"));
  const provider = String(form.get("provider"));
  if (!(LINKABLE as readonly string[]).includes(provider)) redirect(security("bad-provider"));
  const { data, error } = await supabase.auth.linkIdentity({ provider: provider as "google" | "github", options: { redirectTo: `${await siteUrl()}/auth/callback?next=${encodeURIComponent(SECURITY)}` } });
  if (error || !data?.url) redirect(security("link-failed"));
  redirect(data.url);
}

export async function unlinkProvider(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser(PATH);
  if (await isDemoAccount(supabase, user)) redirect(security("unlink-failed"));
  const provider = String(form.get("provider"));
  const { data } = await supabase.auth.getUserIdentities();
  const identities = data?.identities ?? [];
  if (!canUnlink(identities, provider)) redirect(security("last-method"));
  const identity = identities.find((i) => i.provider === provider)!;
  const { error } = await supabase.auth.unlinkIdentity(identity);
  revalidatePath(PATH);
  redirect(security(error ? "unlink-failed" : "unlinked"));
}

/** Signs the person out of every other device (scope "others"), or of everything including this browser (scope "global"). */
export async function signOutSessions(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser(PATH);
  if (await isDemoAccount(supabase, user)) redirect(security("leave-failed"));
  const scope = form.get("scope") === "global" ? "global" : "others";
  await supabase.auth.signOut({ scope });
  if (scope === "global") redirect("/sign-in");
  redirect(security("signed-out-others"));
}

export async function leaveWorkspace(form: FormData): Promise<void> {
  const { supabase, user } = await requireUser(PATH);
  const tenantId = String(form.get("tenant_id"));
  const memberships = await loadMemberships(supabase, user.id);
  const member = memberships.find((m) => m.tenantId === tenantId);
  if (!member) redirect(workspaces("leave-failed"));
  if (member.isDemoAccount) redirect(workspaces("leave-failed"));
  const { error } = await supabase.from("tenant_members").delete().eq("tenant_id", tenantId).eq("user_id", user.id);
  revalidatePath(PATH);
  if (error) redirect(workspaces(error.code === "PV003" ? "last-admin" : "leave-failed"));
  redirect(workspaces("left"));
}

/* ---- Linked verified emails (R-111 FR-4) ---- */

const LINK_ERROR: Record<string, string> = {
  PV030: "You can link at most 10 addresses.",
  PV031: "That address is already on your account.",
  PV032: "Please wait a minute before asking for another code.",
  "22023": "Enter a valid email address.",
};
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Step 1: send a 6-digit code to the new address. The answer is the same whether or not the address can be linked (another person may
 * already have it), so the form never reveals who has which address. The database keeps only a hash of the code.
 */
export async function startLinkEmail(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser(PATH);
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  if (!emailConfigured()) return { error: "Email is not set up on this deployment yet, so we cannot send a code." };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { data, error } = await supabase.rpc("link_email_start", { p_email: email, p_code_hash: sha256(code) });
  if (error) return { error: LINK_ERROR[error.code ?? ""] ?? "We could not start that. Please try again." };
  const send = (Array.isArray(data) ? data[0] : data) as { send?: boolean } | null;
  if (send?.send) {
    const res = await sendLogged("app.link-code", { to: email, ...buildLinkCodeEmail({ firstname: firstNameOfUser(user.user_metadata), code, siteUrl: await siteUrl(), override: await loadEmailOverride("app.link-code") }) });
    if (!res.ok) return { error: res.error };
  }
  revalidatePath(PATH);
  return { ok: `If ${email} can be added, we sent it a 6-digit code. Enter it below within 15 minutes.` };
}

/** Step 2: the code verifies the address. Authorized domains that include it then get a Requested Access row and their admins are told. */
export async function verifyLinkEmail(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser(PATH);
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const code = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code." };
  const { data, error } = await supabase.rpc("link_email_verify", { p_email: email, p_code: code });
  if (error) return { error: "We could not check that code. Please try again." };
  const rows = (data ?? []) as { ok: boolean; tenant_id: string | null; tenant_name: string | null; created: boolean; joined: boolean }[];
  if (!rows[0]?.ok) return { error: "That code is wrong or has expired. Ask for a new one." };
  const fresh = rows.filter((r) => r.created && r.tenant_id).map((r) => ({ tenantId: r.tenant_id!, tenantName: r.tenant_name ?? "Workspace", joined: r.joined }));
  await notifyAdminsOfRequests(fresh, user.email ?? email);
  revalidatePath(PATH);
  return {
    ok: fresh.length === 0
      ? `${email} is verified.`
      : [
          ...(fresh.some((f) => f.joined) ? [`${email} is verified. You joined ${fresh.filter((f) => f.joined).map((f) => f.tenantName).join(", ")} as a Viewer; its admins can change your role.`] : [`${email} is verified.`]),
          ...(fresh.some((f) => !f.joined) ? [`${fresh.filter((f) => !f.joined).map((f) => f.tenantName).join(", ")} ${fresh.filter((f) => !f.joined).length === 1 ? "has" : "have"} been asked to review your access.`] : []),
        ].join(" "),
  };
}

export async function removeLinkedEmail(form: FormData): Promise<void> {
  const { supabase } = await requireUser(PATH);
  const { data, error } = await supabase.rpc("remove_linked_email", { p_email: String(form.get("email") ?? "") });
  revalidatePath(PATH);
  redirect(security(error ? "email-failed" : Number(data) > 0 ? "email-removed-review" : "email-removed"));
}

export async function chooseNotificationEmail(form: FormData): Promise<void> {
  const { supabase } = await requireUser(PATH);
  const { error } = await supabase.rpc("set_notification_email", { p_email: String(form.get("email") ?? "") });
  revalidatePath(PATH);
  redirect(security(error ? "email-failed" : "notify-saved"));
}
