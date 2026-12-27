import "server-only";
import { firstNameOf } from "@/lib/founder-rules";
import { buildSignInChangeEmail } from "@/lib/email/access";
import { loadEmailOverride } from "@/lib/email/override";
import { sendLogged } from "@/lib/email/send";
import { siteUrl } from "@/lib/site-url";

/** What the email says happened. One sentence each, so somebody who did not do it knows at once. */
export const SIGN_IN_CHANGES = {
  "app-added": "An authenticator app was added, so two-factor sign-in is on.",
  "app-removed": "The authenticator app was removed, so two-factor sign-in is off.",
  "passkey-added": "A passkey was added to your account.",
  "passkey-removed": "A passkey was removed from your account.",
  "codes-made": "New recovery codes were made. The old ones no longer work.",
  "code-used": "A recovery code was used to sign in. Set up an authenticator app or a passkey again.",
  "password-changed": "Your password was changed.",
  "address-asked": "Somebody signed in to your account asked to use another address for signing in. It changes when the link we sent to the new address is opened.",
  "reset-by-admin": "An admin of your workspace reset how you prove it is you. You are signed out everywhere. Sign in and add an authenticator app or a passkey again.",
  "reset-by-staff": "Product Velocity support reset how you prove it is you. You are signed out everywhere. Sign in and add an authenticator app or a passkey again.",
} as const;
export type SignInChange = keyof typeof SIGN_IN_CHANGES;

/** Tells the person at their own address that a way to sign in changed. The change stands whether or not the email goes out; true when it did. */
export async function tellSignInChange(to: { email?: string | null; name?: string | null }, change: SignInChange): Promise<boolean> {
  if (!to.email) return false;
  try {
    const site = await siteUrl();
    const mail = buildSignInChangeEmail({ firstname: firstNameOf(to.name ?? "") || undefined, change: SIGN_IN_CHANGES[change], link: `${site}/account?tab=security`, siteUrl: site, override: await loadEmailOverride("app.sign-in-change") });
    return (await sendLogged("app.sign-in-change", { to: to.email, ...mail })).ok;
  } catch {
    console.error(JSON.stringify({ signInChange: "email-failed", change }));
    return false;
  }
}

/** The same, for the signed-in person. */
export const tellMe = (user: { email?: string | null; user_metadata?: Record<string, unknown> }, change: SignInChange) =>
  tellSignInChange({ email: user.email, name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : null }, change);
