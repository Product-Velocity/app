"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { siteUrl } from "@/lib/site-url";
import { checkPassword } from "@/lib/password";
import { normalizeEmail } from "@/lib/validation";
import { afterEmailProof, parseEmailCode } from "@/lib/auth/after-email-proof";
import { tellExistingAccount } from "@/lib/auth/existing-account";
import { resolveSignInEmail } from "@/lib/auth/resolve-sign-in-email";

export type AuthState = { error?: string; message?: string } | null;

/** Result of "Email me a sign-in link". `sent` is true for every valid-looking address, so the answer never says whether an account exists. */
export type LinkState = { sent: boolean; email: string; nonce: number; error?: string } | null;

const callbackUrl = async (next: string) =>
  `${await siteUrl()}/auth/callback?next=${encodeURIComponent(next)}`;

export async function signInWithPassword(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = normalizeEmail(form.get("email"));
  const password = form.get("password");
  const next = safeNext(form.get("next") as string | null);
  if (!email || typeof password !== "string" || password.length === 0) {
    return { error: "Enter your email and password." };
  }
  const supabase = await createClient();
  // R-111 FR-4.2: a verified linked address opens the same person. Anything unknown stays as typed, so the answer never differs.
  const signInEmail = await resolveSignInEmail(email);
  const { error } = await supabase.auth.signInWithPassword({ email: signInEmail, password });
  if (error) {
    // same wording for unknown email, wrong password and unconfirmed email
    return { error: "Email or password is incorrect, or the email is not confirmed yet." };
  }
  redirect(next);
}

/**
 * One-time emailed sign-in link for an EXISTING account.
 * - `shouldCreateUser: false`: this can never create an account.
 * - The reply is identical for unknown addresses, send errors and rate limits
 *   (Supabase allows one email per address per minute, plus a project hourly cap),
 *   so nobody can probe which addresses have an account.
 * - A verified linked address opens the same person (R-111), as password sign-in does.
 * - Two-factor still applies after the link: the app sends the person to /mfa.
 */
export async function sendSignInLink(_prev: LinkState, form: FormData): Promise<LinkState> {
  const email = normalizeEmail(form.get("email"));
  const next = safeNext(form.get("next") as string | null);
  if (!email) return { sent: false, email: "", nonce: Date.now(), error: "Enter your email address first." };
  try {
    const supabase = await createClient();
    const target = await resolveSignInEmail(email);
    await supabase.auth.signInWithOtp({
      email: target,
      options: { shouldCreateUser: false, emailRedirectTo: await callbackUrl(next) },
    });
  } catch {
    // same answer on any failure
  }
  return { sent: true, email, nonce: Date.now() };
}

/**
 * The code from a sign-up, sign-in or confirm-your-address email, typed in instead of using the link. It is the same one-time token: using one ends
 * the other. One answer for a wrong, used or expired code and for an address without an account.
 */
export async function signInWithCode(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = normalizeEmail(form.get("email"));
  const code = parseEmailCode(form.get("code"));
  const next = safeNext(form.get("next") as string | null);
  if (!email || !code) return { error: "Enter the code from the email. It has at least 6 digits." };
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email: await resolveSignInEmail(email), token: code, type: "email" });
  if (error) {
    return { error: error.status === 429 ? "Too many tries. Wait a few minutes, or use the link in the email." : "That code is not right, or it was used or has expired. Check the newest email, or resend it." };
  }
  redirect(await afterEmailProof(supabase, next));
}

/** "Resend" on the check-your-email screen after creating an account. Same answer whatever happened. */
export async function resendSignUp(_prev: LinkState, form: FormData): Promise<LinkState> {
  const email = normalizeEmail(form.get("email"));
  const next = safeNext(form.get("next") as string | null);
  if (!email) return { sent: false, email: "", nonce: Date.now(), error: "Enter your email address first." };
  try {
    const supabase = await createClient();
    await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: await callbackUrl(next) } });
  } catch {
    // same answer on any failure
  }
  return { sent: true, email, nonce: Date.now() };
}

export async function signUp(_prev: AuthState, form: FormData): Promise<AuthState> {
  const email = normalizeEmail(form.get("email"));
  const password = form.get("password");
  const next = safeNext(form.get("next") as string | null);
  if (!email) return { error: "Enter a valid email address." };
  if (typeof password !== "string" || !checkPassword(password, { email }).ok) {
    return { error: "Choose a stronger password: follow the checklist under the password field." };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: await callbackUrl(next) },
  });
  if (error) return { error: "We could not create that account. Try again or sign in." };
  // Supabase sends nothing to an address that already has an account, so we tell its owner, after this answer has gone out
  after(() => tellExistingAccount(email, next));
  // identical message whether or not the address already exists
  return { message: "sent" };
}

export async function signInWithProvider(form: FormData): Promise<void> {
  const provider = form.get("provider");
  const next = safeNext(form.get("next") as string | null);
  if (provider !== "google" && provider !== "github") redirect("/sign-in?error=provider");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: await callbackUrl(next) },
  });
  if (error || !data.url) redirect(`/sign-in?error=provider&next=${encodeURIComponent(next)}`);
  redirect(data.url);
}
