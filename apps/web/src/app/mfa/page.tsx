import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";
import { needsSecondStep } from "@/lib/auth/second-step";
import { MfaForm } from "./form";

export const metadata = { title: "Two-factor sign-in · Product Velocity" };

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  if (!(await needsSecondStep(supabase))) redirect(next);

  return (
    <main className="auth-page">
      <div className="card auth-card">
        <h1>Two-factor sign-in</h1>
        <p className="muted">Open your authenticator app and enter the current 6-digit code.</p>
        <MfaForm next={next} />
        <form action="/auth/sign-out" method="post">
          <button className="link-button" type="submit">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
