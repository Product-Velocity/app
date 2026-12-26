"use client";

import { useActionState, useState } from "react";
import { canSubmitNewPassword, NewPasswordFields, PasswordField } from "@/components/password-field";
import { LinkSent } from "@/components/link-sent";
import { PasskeyAutofill } from "@/components/passkey-autofill";
import { LastUsed } from "@/components/last-used";
import { tryMethod } from "@/lib/auth/device-memory";
import { resendSignUp, sendSignInLink, signInWithPassword, signUp, type AuthState, type LinkState } from "./actions";

/**
 * `mode` comes from the page URL so sign-in and create-account are separate
 * page loads: password managers decide whether to offer a generated password
 * when the page loads, not after a client-side switch.
 */
export function PasswordForm({ next, mode, knownEmail }: { next: string; mode: "sign-in" | "sign-up"; /** Somebody signed in who has to sign in again. */ knownEmail?: string }) {
  const [email, setEmail] = useState(knownEmail ?? "");
  const [password, setPassword] = useState("");
  const [state, action, pending] = useActionState<AuthState, FormData>(
    mode === "sign-in" ? signInWithPassword : signUp,
    null,
  );

  const [linkState, linkAction, linkPending] = useActionState<LinkState, FormData>(sendSignInLink, null);
  const [resend, resendAction, resending] = useActionState<LinkState, FormData>(resendSignUp, null);
  const [dismissed, setDismissed] = useState(false);

  const canSubmit = mode === "sign-in" ? password.length > 0 : canSubmitNewPassword(password, email);
  const otherHref = `/sign-in?${mode === "sign-in" ? "mode=sign-up&" : ""}next=${encodeURIComponent(next)}`;

  const sent = mode === "sign-in" && linkState?.sent && !dismissed ? linkState : null;
  if (sent) {
    return (
      <LinkSent
        key={sent.nonce}
        email={sent.email}
        lifetime="60 minutes"
        resendAction={linkAction}
        resendFields={
          <>
            <input type="hidden" name="email" value={sent.email} />
            <input type="hidden" name="next" value={next} />
          </>
        }
        pending={linkPending}
        codeNext={next}
        onBack={() => setDismissed(true)}
        backLabel="Use a different email or sign in with a password"
      />
    );
  }

  if (mode === "sign-up" && state?.message) {
    // the same screen whether or not the address already has an account
    return (
      <LinkSent
        key={resend?.nonce ?? 0}
        title="Confirm your email"
        email={email}
        lead={<>We sent an email to <strong>{email}</strong>: a link and a code, or a note that you already have an account.</>}
        lifetime="60 minutes"
        resendAction={resendAction}
        resendFields={
          <>
            <input type="hidden" name="email" value={email} />
            <input type="hidden" name="next" value={next} />
          </>
        }
        pending={resending}
        codeNext={next}
        extra={<p className="hint">If your company already uses Product Velocity, confirming your work address is what lets you join its workspace.</p>}
        onBack={() => window.location.assign(`/sign-in?next=${encodeURIComponent(next)}`)}
        backLabel="Already have an account? Sign in"
      />
    );
  }

  return (
    <form action={action} className="stack">
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="email">{mode === "sign-in" ? "Email" : "Work email"}</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete={mode === "sign-in" ? "username webauthn" : "username"}
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>
      {mode === "sign-in" ? (
        <>
        <PasswordField
          name="password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
        <a className="link-button forgot" href={`/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ""}`}>
          Forgot password?
        </a>
        </>
      ) : (
        <NewPasswordFields
          password={password}
          onPassword={setPassword}
          email={email}
        />
      )}
      {state?.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      <button className="btn btn-primary" type="submit" disabled={pending || !canSubmit} onClick={() => tryMethod("password")}>
        {pending ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
        {mode === "sign-in" && <LastUsed method="password" />}
      </button>
      {mode === "sign-in" && (
        <>
          <button
            className="btn"
            type="submit"
            formNoValidate
            disabled={linkPending}
            formAction={(fd) => {
              setDismissed(false); tryMethod("link");
              linkAction(fd);
            }}
          >
            {linkPending ? "Sending…" : "Email me a sign-in link or code"}
            <LastUsed method="link" />
          </button>
          {linkState?.error && !linkState.sent && (
            <p role="alert" className="error">
              {linkState.error}
            </p>
          )}
        </>
      )}
      {mode === "sign-in" && <PasskeyAutofill next={next} />}
      {mode === "sign-up" && <p className="hint">We email you a link and a code to confirm your address.</p>}
      {/* plain link on purpose: a full page load gives password managers a fresh, correct form */}
      {knownEmail === undefined ? (
        <a className="link-button" href={otherHref}>
          {mode === "sign-in" ? "New here? Create an account" : "Have an account? Sign in"}
        </a>
      ) : (
        <a className="link-button" href={next}>Go back without changing anything</a>
      )}
    </form>
  );
}
