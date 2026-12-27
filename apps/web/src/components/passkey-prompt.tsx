"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { passkeyChanged } from "@/app/(workspace)/settings/security/actions";
import { confirmMethod, mayAskForPasskey, passkeyAskDeclined } from "@/lib/auth/device-memory";
import { addPasskeyHere, createPasskeyClient, hasPasskeyHere, passkeyErrorText, platformPasskeyAvailable, rememberPasskeyHere } from "@/lib/supabase/passkey";

type State = "hidden" | "ask" | "busy" | "done" | "confirm";

/**
 * Shown once in the app just after signing in without a passkey: "next time, use your face, fingerprint or PIN". Only on a device that can do it,
 * for somebody without a passkey, at most twice per browser. It also settles which method counts as "last used" here.
 */
export function PasskeyPrompt({ fresh }: { fresh: boolean }) {
  const [state, setState] = useState<State>("hidden");
  const tab = useSearchParams().get("tab");
  const onSecurity = usePathname().endsWith("/account") && tab === "security"; // that page has its own button and list
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    confirmMethod();
    if (!fresh || hasPasskeyHere() || !mayAskForPasskey()) return;
    let off = false;
    void (async () => {
      if (!(await platformPasskeyAvailable()) || off) return;
      const { data, error: e } = await createPasskeyClient().auth.passkey.list();
      if (!off && !e && (data ?? []).length === 0) setState("ask");
    })().catch(() => undefined); // no answer, no question
    return () => { off = true; };
  }, [fresh]);

  if (state === "hidden" || onSecurity) return null;
  if (state === "done") return <div className="notice-box" role="status">Passkey added. Next time, choose <strong>Sign in with a passkey</strong>.</div>;

  if (state === "confirm") return <div className="notice-box" role="status">Passkey added. Open <a href="/account?tab=security">Sign-in &amp; security</a> to confirm it is yours.</div>;

  const add = async () => {
    setState("busy"); setError(null);
    const r = await addPasskeyHere(createPasskeyClient());
    if (r.error?.code === "webauthn_credential_exists") { rememberPasskeyHere(); setState("done"); return; }
    if (r.error) { setError(passkeyErrorText(r.error)); setState("ask"); return; }
    void passkeyChanged("added").catch(() => undefined);
    setState(r.trusted ? "done" : "confirm");
  };
  return (
    <div className="notice-box passkey-prompt" role="region" aria-label="Quicker sign-in">
      <span><strong>Sign in quicker next time.</strong> Use your face, fingerprint or PIN on this device instead of a password or code. Only do this on a device that is yours.</span>
      <span className="passkey-prompt-actions">
        <button type="button" className="btn btn-primary" disabled={state === "busy"} onClick={() => void add()}>{state === "busy" ? "Waiting for your device…" : "Add a passkey"}</button>
        <button type="button" className="btn" disabled={state === "busy"} onClick={() => { passkeyAskDeclined(); setState("hidden"); }}>Not now</button>
      </span>
      {error && <span role="alert" className="error">{error}</span>}
    </div>
  );
}
