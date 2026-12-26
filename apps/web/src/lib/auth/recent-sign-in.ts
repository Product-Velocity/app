import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requestedUx } from "@/lib/session";
import { withUxPrefix } from "@/lib/account-path";

/**
 * Changing who can do what, connecting a tool and the workspace's sign-in rules need a sign-in of the last 12 hours (issue #810, slice 6).
 * The database decides and refuses with PV044; here the person is sent to confirm it is them, and comes back to the page they were on.
 */
export async function askToConfirm(back: string): Promise<never> {
  redirect(`/mfa?again=1&next=${encodeURIComponent(withUxPrefix(back, await requestedUx()))}`);
}

/** After a refused write. Any other error is left to the caller. */
export async function confirmIfAsked(error: { code?: string } | null | undefined, back: string): Promise<void> {
  if (error?.code === "PV044") await askToConfirm(back);
}

export const signedInLately = async (supabase: Pick<SupabaseClient, "rpc">): Promise<boolean> => (await supabase.rpc("signed_in_lately")).data === true;

/** Before sending somebody to another service to connect it: the database would refuse only after they come back. */
export async function requireRecentSignIn(supabase: Pick<SupabaseClient, "rpc">, back: string): Promise<void> {
  if (!(await signedInLately(supabase))) await askToConfirm(back);
}
