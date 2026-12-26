import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { signedInLately } from "@/lib/auth/recent-sign-in";
import { isDemoEmail } from "@/lib/demo-account";
import { PasswordForm } from "./sign-in-form";
import { AuthShell } from "@/components/auth-shell";
import { PasskeySignIn } from "@/components/passkey-sign-in";
import { AuthProviders } from "@/components/auth-providers";

export const metadata = { title: "Sign in · Product Velocity" };

const ERRORS: Record<string, string> = {
  callback:
    "That link could not sign you in. If you just confirmed your email, it is confirmed: sign in below. Otherwise the link may have expired, so please try again.",
  provider: "That sign-in method is not available right now. Use email, or try again later.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; mode?: string; again?: string }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  // A real session goes straight on. The shared demo session never does: it is not an account, and "Sign in" must always let a person sign in
  // (it used to bounce them back into the demo). Signing in replaces the demo session.
  const member = !!data.user && !isDemoEmail(data.user.email);
  // sent here by /mfa because a change needs a recent sign-in: the one case where somebody signed in signs in again
  const again = member && params.again === "1" && !(await signedInLately(supabase));
  if (member && !again) redirect(next);
  const mode = params.mode === "sign-up" && !again ? "sign-up" : "sign-in";

  return (
    <AuthShell>
      <div>
        <h1>{again ? "Confirm it is you" : mode === "sign-up" ? "Create your account" : "Sign in"}</h1>
        <p className="sub">{again ? "You signed in more than 12 hours ago, and this change needs a recent sign-in. Sign in again and make the change." : mode === "sign-up" ? "Start with one roadmap." : "Welcome back."}</p>
      </div>
      {params.error && ERRORS[params.error] && (
        <p role="alert" className="error">
          {ERRORS[params.error]}
        </p>
      )}
      {/* the quickest and safest first: a passkey (only where this device has one), then Google or GitHub, then email */}
      {mode === "sign-in" && <PasskeySignIn next={next} />}
      <AuthProviders next={next} />
      <PasswordForm next={next} mode={mode} knownEmail={again ? (data.user?.email ?? "") : undefined} />
    </AuthShell>
  );
}
