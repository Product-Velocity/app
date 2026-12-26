"use client";

import { useActionState, useEffect, useState } from "react";
import { signInWithCode, type AuthState } from "@/app/sign-in/actions";

const COOLDOWN_SECONDS = 60;

/** The code from the email, for people who read their mail on another device. Signs in and goes on to `next`. */
export function EmailCodeForm({ email, next }: { email: string; next: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signInWithCode, null);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="email-code">Code from the email</label>
        <input id="email-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 \-]*" maxLength={14} required autoFocus aria-describedby={state?.error ? "email-code-error" : undefined} aria-invalid={state?.error ? true : undefined} />
      </div>
      {state?.error && <p id="email-code-error" role="alert" className="error">{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Checking…" : "Continue"}</button>
    </form>
  );
}

/**
 * "Check your email" view after asking for a one-time sign-in or reset link.
 * The same words are shown whether or not the address has an account.
 * Mount it with a new `key` per send so the 60-second resend timer restarts.
 */
export function LinkSent({
  title = "Check your email",
  email,
  lifetime,
  resendAction,
  resendFields,
  pending,
  onBack,
  backLabel,
  lead,
  extra,
  codeNext,
  ownAddress = false,
}: {
  title?: string;
  email: string;
  lifetime: string;
  resendAction: (form: FormData) => void;
  resendFields: React.ReactNode;
  pending: boolean;
  onBack?: () => void;
  backLabel?: string;
  /** Replaces the first sentence (default: "If <email> has an account, we sent a link."). */
  lead?: React.ReactNode;
  /** Shown under the notice, e.g. what to do next. */
  extra?: React.ReactNode;
  /** Set when the email also carries a code: shows the code box, and where to go once it is right. */
  codeNext?: string;
  /** The person is signed in and this is their own address, so nothing has to stay hidden. */
  ownAddress?: boolean;
}) {
  const [left, setLeft] = useState(COOLDOWN_SECONDS);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <div className="stack" role="status">
      <div>
        <h1>{title}</h1>
        <p className="sub">
          {lead ?? (
            <>
              If <strong>{email}</strong> has an account, we sent a link{codeNext ? " and a code" : ""}.
            </>
          )}{" "}
          {codeNext ? "Enter the code here, or open the link. Either one works once and expires" : "It works once and expires"} in {lifetime}.
        </p>
      </div>
      {codeNext && <EmailCodeForm email={email} next={codeNext} />}
      <p className="notice">
        Nothing yet? Check your spam folder.{!ownAddress && " For your security we show this message whether or not the address has an account."}
      </p>
      {extra}
      <form action={resendAction}>
        {resendFields}
        <button className="btn" type="submit" disabled={left > 0 || pending}>
          {left > 0 ? `Resend email in ${left} s` : pending ? "Sending…" : "Resend email"}
        </button>
      </form>
      {onBack && (
        <button className="link-button" type="button" onClick={onBack}>
          {backLabel}
        </button>
      )}
    </div>
  );
}
