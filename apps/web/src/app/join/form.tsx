"use client";

import { useActionState } from "react";
import { LinkSent } from "@/components/link-sent";
import type { LinkState } from "@/app/sign-in/actions";
import { sendJoinCode } from "./actions";

/** Step 1 for people who signed in with Google or GitHub: prove they can read mail at the work address. */
export function ConfirmWorkEmail({ email }: { email: string }) {
  const [state, action, pending] = useActionState<LinkState, FormData>(sendJoinCode, null);
  if (state?.sent) {
    return (
      <LinkSent
        key={state.nonce}
        title="Check your work email"
        email={state.email}
        lead={<>We sent a link and a code to <strong>{state.email}</strong>.</>}
        lifetime="60 minutes"
        resendAction={action}
        resendFields={null}
        pending={pending}
        codeNext="/join"
        ownAddress
      />
    );
  }
  return (
    <form action={action} className="stack">
      <p>First confirm that you can read email at <strong>{email}</strong>. We send you a link and a code.</p>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Email me the code"}</button>
    </form>
  );
}
