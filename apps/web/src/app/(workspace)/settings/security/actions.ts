"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { loadMemberships, requireUser } from "@/lib/session";
import { newRecoveryCodes, recoveryCodeHash } from "@/lib/auth/recovery-codes";
import { tellMe } from "@/lib/auth/sign-in-change";

export type EnrollStart = { factorId: string; qr: string; secret: string } | { error: string };
export type Result = { ok: true } | { ok: false; error: string };
/** `codes` is shown once and kept nowhere; null when the app was added but the codes could not be saved. */
export type EnrollResult = { ok: true; codes: string[] | null } | { ok: false; error: string };

const PATH = "/account?tab=security";
const PAGE = "/account";
const SETUP = { whileSettingUp: true }; // also used by /set-up-sign-in, before the person has any method

export async function startEnrollment(): Promise<EnrollStart> {
  const { supabase, user, settingUp } = await requireUser(PATH, SETUP);
  // everybody shares the demo account: an app on it would lock the next visitor out
  if (!settingUp && (await loadMemberships(supabase, user.id)).some((m) => m.isDemoAccount)) return { error: "The demo account cannot change how it signs in." };
  // drop abandoned, never-verified attempts so they do not pile up
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator app" });
  if (error || !data) return { error: "Could not start setup. Please try again." };
  return { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/** A new set replaces the old one. Only the hashes leave this function for the database. */
async function saveNewCodes(supabase: Pick<SupabaseClient, "rpc">): Promise<string[] | null> {
  const codes = newRecoveryCodes();
  const { error } = await supabase.rpc("set_recovery_codes", { p_hashes: codes.map((c) => recoveryCodeHash(c)) });
  return error ? null : codes;
}

export async function confirmEnrollment(factorId: string, code: string): Promise<EnrollResult> {
  const { supabase, user } = await requireUser(PATH, SETUP);
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return { ok: false, error: "Enter the 6-digit code." };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
  if (error) return { ok: false, error: "That code is not correct. Try the newest code." };
  // added from this signed-in session: it counts from now on (the database refuses when the session itself did not prove enough)
  const { data: trusted } = await supabase.rpc("trust_sign_in_method", { p_kind: "totp", p_id: factorId });
  if (trusted !== true) {
    // never leave an app that does not count: its codes would open nothing
    await supabase.auth.mfa.unenroll({ factorId });
    return { ok: false, error: "This sign-in cannot add an app. Sign out, sign in with your passkey, and set it up again." };
  }
  const codes = await saveNewCodes(supabase);
  await tellMe(user, "app-added");
  revalidatePath(PAGE);
  return { ok: true, codes };
}

export async function makeRecoveryCodes(): Promise<EnrollResult> {
  const { supabase, user } = await requireUser(PATH);
  const codes = await saveNewCodes(supabase);
  if (!codes) return { ok: false, error: "The codes could not be made, and any old codes still work. If you use a passkey, sign out, sign in with it, and try again." };
  await tellMe(user, "codes-made");
  revalidatePath(PAGE);
  return { ok: true, codes };
}

export async function removeFactor(factorId: string): Promise<Result> {
  const { supabase, user } = await requireUser(PATH);
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  // Supabase lets only a session that entered the code remove the app; a passkey sign-in does not count for it
  if (error) return { ok: false, error: "This sign-in cannot turn it off. Sign out, sign in with your password or an email link and the code from your app, then try again." };
  await tellMe(user, "app-removed");
  revalidatePath(PAGE);
  return { ok: true };
}

/** Passkeys are added and removed by the browser itself; it then calls this, so the person is told by email. */
export async function passkeyChanged(change: "added" | "removed"): Promise<void> {
  const supabase = await createClient(); // whoever just added one may still have to use it before the rest opens
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return;
  if (change === "added" || change === "removed") await tellMe(user, `passkey-${change}`);
}
