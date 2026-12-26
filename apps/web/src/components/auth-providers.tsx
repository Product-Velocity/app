"use client";

import { signInWithProvider } from "@/app/sign-in/actions";
import { LastUsed } from "@/components/last-used";
import { tryMethod } from "@/lib/auth/device-memory";

/** Google and GitHub, above the email form so people default to them. */
export function AuthProviders({ next, hint }: { next: string; hint?: string }) {
  return (
    <>
      <div className="auth-providers">
        {(["google", "github"] as const).map((provider) => (
          <form key={provider} action={signInWithProvider} onSubmit={() => tryMethod(provider)}>
            <input type="hidden" name="provider" value={provider} />
            <input type="hidden" name="next" value={next} />
            <button className="btn btn-wide" type="submit">
              Continue with {provider === "google" ? "Google" : "GitHub"}
              <LastUsed method={provider} />
            </button>
          </form>
        ))}
      </div>
      {hint && <p className="hint auth-center">{hint}</p>}
      <div className="divider" role="separator">
        <span>or use email</span>
      </div>
    </>
  );
}
