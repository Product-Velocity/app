import type { createClient } from "@/lib/supabase/server";
import { rememberTenant } from "@/lib/session";
import { needsSecondStep } from "@/lib/auth/second-step";
import { acceptInviteToken, inviteTokenFromNext } from "@/lib/invite-accept";

/**
 * Where a person goes after an emailed link or code signed them in. An invitation is accepted in the same step, unless two-factor still comes
 * first: then the invitation page sends the person to the code step and back.
 */
export async function afterEmailProof(supabase: Awaited<ReturnType<typeof createClient>>, next: string): Promise<string> {
  const inviteToken = inviteTokenFromNext(next);
  if (!inviteToken) return next;
  if (await needsSecondStep(supabase)) return next;
  const accepted = await acceptInviteToken(supabase, inviteToken);
  if (!accepted.ok) return next; // the invitation page shows why (wrong address, already a member, expired)
  await rememberTenant(accepted.tenantId);
  return "/onboarding/welcome";
}

/** The code from one of our emails as digits (spaces and dashes from a paste are fine), or null. */
export function parseEmailCode(raw: unknown): string | null {
  const code = typeof raw === "string" ? raw.replace(/[\s-]/g, "") : "";
  return /^\d{6,10}$/.test(code) ? code : null;
}
