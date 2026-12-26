import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { signInStatus } from "@/lib/auth/second-step";
import { Passkeys } from "@/app/(workspace)/settings/security/passkeys";
import { TwoFactor } from "@/app/(workspace)/settings/security/two-factor";

export const metadata = { title: "Secure your sign-in · Product Velocity" };

/**
 * For somebody who has to have a strong sign-in and has none yet (issue #810, slice 5). It stands outside the workspace: until a method is added the
 * database answers nothing else. A new passkey is used once straight away (/mfa), which also proves that it works.
 */
export default async function SetUpSignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const { state } = await signInStatus(supabase);
  const mfa = `/mfa?next=${encodeURIComponent(next)}`;
  if (state === "code" || state === "passkey") redirect(mfa);
  const [{ data: listed }, { data: left, error }] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.rpc("recovery_codes_left")]);
  const factors = (listed?.totp ?? []).map((f) => ({ id: f.id, name: f.friendly_name ?? "Authenticator app" }));

  return (
    <main className="auth-page">
      <div className="card auth-card stack">
        <h1>Secure your sign-in</h1>
        {state === "ok" ? (
          // not a redirect: the new recovery codes may be on screen
          <p role="status"><strong>Your sign-in is secure.</strong> Save your recovery codes, then <a href={next}>continue to Product Velocity</a>.</p>
        ) : (
          <p>Your account can open a workspace that asks for more than a password. Add one of these to go on. It takes about a minute.</p>
        )}
        {state !== "ok" && <><h2>Passkey (quickest)</h2><Passkeys addedHref={mfa} /></>}
        <h2>{state === "ok" ? "Authenticator app" : "Or an authenticator app"}</h2>
        <TwoFactor factors={factors} codesLeft={error ? null : Number(left ?? 0)} />
        <form action="/auth/sign-out" method="post"><button className="link-button" type="submit">Sign out</button></form>
      </div>
    </main>
  );
}
