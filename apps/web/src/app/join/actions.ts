"use server";

import { redirect } from "next/navigation";
import { syncDomainAccess } from "@/lib/access-requests";
import { loadMemberships, rememberTenant, requireUser } from "@/lib/session";
import { siteUrl } from "@/lib/site-url";
import type { LinkState } from "@/app/sign-in/actions";

/** Emails the signed-in person a link and a code at their own address. Never takes an address from the form. */
export async function sendJoinCode(): Promise<LinkState> {
  const { supabase, user } = await requireUser("/join");
  if (!user.email) return { sent: false, email: "", nonce: Date.now(), error: "Your account has no email address. Add one under Account first." };
  const { error } = await supabase.auth.signInWithOtp({
    email: user.email,
    options: { shouldCreateUser: false, emailRedirectTo: `${await siteUrl()}/auth/callback?next=${encodeURIComponent("/join")}` },
  });
  // it is the person's own address, so a failure can be said plainly
  if (error) return { sent: false, email: user.email, nonce: Date.now(), error: error.status === 429 ? "We just sent you an email. Wait a minute before asking for another." : "We could not send the email. Please try again." };
  return { sent: true, email: user.email, nonce: Date.now() };
}

/** Joins, or asks to join, the company's workspaces. The database decides: a listed domain, an admin who works there, a confirmed address. */
export async function joinCompany(): Promise<void> {
  const { supabase, user } = await requireUser("/join");
  const rows = await syncDomainAccess(supabase, user.email ?? "");
  const joined = rows.find((r) => r.joined);
  if (joined) {
    await rememberTenant(joined.tenantId);
    redirect("/portfolio");
  }
  if (rows.length === 0) redirect("/join?status=none");
  redirect((await loadMemberships(supabase, user.id)).length > 0 ? "/join?status=asked" : "/access-requested");
}
