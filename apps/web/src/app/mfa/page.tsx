import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { signInStatus } from "@/lib/auth/second-step";
import { MfaForm } from "./form";
import { PasskeyStep } from "./passkey-step";

export const metadata = { title: "Two-factor sign-in · Product Velocity" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const { state } = await signInStatus(supabase);
  if (state === "ok") redirect(next);
  if (state === "setup") redirect(`/set-up-sign-in?next=${encodeURIComponent(next)}`);

  return (
    <main className="auth-page">
      <div className="card auth-card">
        <h1>{state === "passkey" ? "Use your passkey" : "Two-factor sign-in"}</h1>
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
