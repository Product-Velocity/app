import "server-only";
import { buildExistingAccountEmail } from "@/lib/email/access";
import { loadEmailOverride } from "@/lib/email/override";
import { sendLogged } from "@/lib/email/send";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * After a sign-up: when the address already has a confirmed account, tell its owner by email (issue #810), because Supabase sends nothing then.
 * The database decides and allows one per person in 12 hours. Run it after the answer has gone out, and never let the page know what happened:
 * neither the words nor the time taken may say whether an address has an account.
 */
export async function tellExistingAccount(email: string, next: string): Promise<void> {
  try {
    const { data } = await createAdminClient({ via: "system" }).rpc("claim_existing_account_notice", { p_email: email });
    if (data !== true) return;
    const site = await siteUrl();
    const mail = buildExistingAccountEmail({ link: `${site}/sign-in?next=${encodeURIComponent(next)}`, siteUrl: site, override: await loadEmailOverride("app.existing-account") });
    await sendLogged("app.existing-account", { to: email, ...mail });
  } catch {
    console.error(JSON.stringify({ existingAccount: "email-failed" }));
  }
}
