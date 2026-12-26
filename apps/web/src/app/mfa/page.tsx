import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { signInStatus } from "@/lib/auth/second-step";
import { signedInLately } from "@/lib/auth/recent-sign-in";
import { MfaForm } from "./form";
import { PasskeyStep } from "./passkey-step";

export const metadata = { title: "Two-factor sign-in · Product Velocity" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string; again?: string }> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const { state } = await signInStatus(supabase);
  // a sensitive change asked for a recent sign-in: the code again for somebody with an authenticator app, else signing in again
  const again = state === "ok" && params.again === "1" && !(await signedInLately(supabase));
  if (again && !(await supabase.auth.mfa.listFactors()).data?.totp.length) redirect(`/sign-in?again=1&next=${encodeURIComponent(next)}`);
  if (state === "ok" && !again) redirect(next);
  if (state === "setup") redirect(`/set-up-sign-in?next=${encodeURIComponent(next)}`);

  return (
    <main className="auth-page">
      <div className="card auth-card">
        <h1>{again ? "Confirm it is you" : state === "passkey" ? "Use your passkey" : "Two-factor sign-in"}</h1>
        {again && <p className="muted">You signed in more than 12 hours ago, and this change needs a recent sign-in. Afterwards you are back on the page, where you can make the change again.</p>}
        {state === "passkey" ? <PasskeyStep next={next} /> : <MfaForm next={next} />}
        <form action="/auth/sign-out" method="post">
          <button className="link-button" type="submit">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
