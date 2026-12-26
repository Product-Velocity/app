"use client";

import { useActionState, useState } from "react";
import { submitRecoveryCode, verifyMfa, type MfaState } from "./actions";

/** The second step of sign-in: the code from the app or, when the app is gone, one recovery code. */
export function MfaForm({ next }: { next: string }) {
  const [recovery, setRecovery] = useState(false);
  return (
    <div className="stack">
      {recovery ? <RecoveryForm /> : <AppForm next={next} />}
      <button className="link-button" type="button" onClick={() => setRecovery((v) => !v)}>
        {recovery ? "Use my authenticator app" : "Lost your authenticator app? Use a recovery code"}
      </button>
    </div>
  );
}

function AppForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<MfaState, FormData>(verifyMfa, null);
  return (
    <form action={action} className="stack">
      <p className="muted">Open your authenticator app and enter the current 6-digit code.</p>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="code">Authentication code</label>
        <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" required autoFocus />
      </div>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Checking…" : "Verify"}</button>
    </form>
  );
}

export function RecoveryForm() {
  const [state, action, pending] = useActionState<MfaState, FormData>(submitRecoveryCode, null);
  return (
    <form action={action} className="stack">
      <p className="muted">Enter one of the recovery codes you saved. It signs out your other devices and uses up the whole set; you then add a new authenticator app or passkey.</p>
      <div className="field">
        <label htmlFor="recovery_code">Recovery code</label>
        <input id="recovery_code" name="recovery_code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} placeholder="ABCD-EFGH-2345-6789" className="mono" required autoFocus />
      </div>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Checking…" : "Use this code"}</button>
      <p className="muted">No codes left? Ask an admin of your workspace to reset your sign-in on the Members page.</p>
    </form>
  );
}
