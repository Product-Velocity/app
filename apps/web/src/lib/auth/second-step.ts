import type { SupabaseClient } from "@supabase/supabase-js";

type Client = Pick<SupabaseClient, "rpc"> & { auth: { mfa: Pick<SupabaseClient["auth"]["mfa"], "getAuthenticatorAssuranceLevel"> } };

/**
 * Does this session still have to do the second step of sign-in? The one place the app decides it (issue #810).
 *
 * Only a person with an authenticator app whose session has no code yet needs a closer look, so everybody else costs no request. For them the
 * database answers, with the same function that guards every data request (`check_request_session`): a trusted passkey counts as finished.
 * If it cannot answer, the step is due.
 */
export async function needsSecondStep(supabase: Client): Promise<boolean> {
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!aal || aal.nextLevel !== "aal2" || aal.currentLevel === "aal2") return false;
  const { data, error } = await supabase.rpc("session_needs_second_step");
  return Boolean(error) || data !== false;
}
