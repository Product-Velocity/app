import type { SupabaseClient } from "@supabase/supabase-js";

type Client = Pick<SupabaseClient, "rpc"> & { auth: { mfa: Pick<SupabaseClient["auth"]["mfa"], "getAuthenticatorAssuranceLevel"> } };

/** ok, enter the app's code, sign in with the passkey, or add one of the two first. */
export type SignInState = "ok" | "code" | "passkey" | "setup";
export type SignInStatus = { state: SignInState; /** the day a method will be required of somebody who has none yet */ dueAt: string | null };

/**
 * Where this sign-in stands. The one place the app asks (issue #810); the database answers with the same function that guards every data request
 * (`check_request_session`), so the pages and the database cannot disagree. If it cannot answer, somebody with an authenticator app and no code yet
 * still has to enter it; for everybody else the database remains the guard.
 */
export async function signInStatus(supabase: Client): Promise<SignInStatus> {
  const { data, error } = await supabase.rpc("sign_in_status");
  const row = (Array.isArray(data) ? data[0] : data) as { state?: string; due_at?: string | null } | null | undefined;
  if (!error && row && ["ok", "code", "passkey", "setup"].includes(row.state ?? "")) return { state: row.state as SignInState, dueAt: row.due_at ?? null };
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return { state: aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2" ? "code" : "ok", dueAt: null };
}

/** Is anything still to do before this session is signed in? /mfa then shows what. */
export const needsSecondStep = async (supabase: Client): Promise<boolean> => (await signInStatus(supabase)).state !== "ok";
