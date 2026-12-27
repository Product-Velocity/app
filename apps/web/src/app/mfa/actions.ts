"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { recoveryCodeHash } from "@/lib/auth/recovery-codes";
import { tellMe } from "@/lib/auth/sign-in-change";

export type MfaState = { error?: string } | null;

/** Second step of sign-in for people who enabled an authenticator app. */
export async function verifyMfa(_prev: MfaState, form: FormData): Promise<MfaState> {
  const code = String(form.get("code") ?? "").replace(/\s+/g, "");
  const next = safeNext(form.get("next") as string | null, "/app");
  if (!/^\d{6}$/.test(code)) return { error: "Enter the 6-digit code from your authenticator app." };

  const supabase = await createClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) redirect("/sign-in");
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp[0];
  if (!factor) redirect(next);

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) return { error: "That code is not correct. Try the newest code." };
  redirect(next);
}

/**
 * The way in without the authenticator app. The database checks the code, spends the set and takes the lost app off in one step; the person then
 * sets up a new one on the Security page. Every other device is signed out: whoever holds the lost phone may be signed in there.
 */
export async function submitRecoveryCode(_prev: MfaState, form: FormData): Promise<MfaState> {
  const hash = recoveryCodeHash(String(form.get("recovery_code") ?? ""));
  if (!hash) return { error: "A recovery code has 16 letters and digits, like ABCD-EFGH-2345-6789." };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  const { data: result, error } = await supabase.rpc("use_recovery_code", { p_hash: hash });
  if (error) return { error: "We could not check that code. Please try again." };
  if (result === "locked") return { error: "Too many wrong codes. Wait 15 minutes, then try again." };
  if (result !== "ok") return { error: "That code is not correct, or it was used or replaced. Try another one." };
  await supabase.auth.signOut({ scope: "others" });
  await supabase.auth.refreshSession(); // the signed-in session forgets the removed app
  await tellMe(data.user, "code-used");
  redirect("/account?tab=security&status=recovered");
}
