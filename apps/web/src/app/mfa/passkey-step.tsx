"use client";

import { useState } from "react";
import { RecoveryForm } from "./form";
import { tryMethod } from "@/lib/auth/device-memory";
import { createPasskeyClient, passkeyErrorText, passkeysSupported, rememberPasskeyHere, withPlatformPasskeys } from "@/lib/supabase/passkey";

/** The second step for somebody whose strong method is a passkey: use it now. A passkey on another device works too (the browser shows a QR code). */
export function PasskeyStep({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState(false);
  const go = async () => {
    if (!passkeysSupported()) { setError("This browser cannot use passkeys. Open Product Velocity in another browser, or use a recovery code."); return; }
    setBusy(true); setError(null);
    const { error: e } = await withPlatformPasskeys(() => createPasskeyClient().auth.signInWithPasskey());
    if (e) { setError(passkeyErrorText(e as { code?: string; name?: string })); setBusy(false); return; }
    rememberPasskeyHere(); tryMethod("passkey");
    window.location.assign(next); // a full load, so the server reads the new session
  };
  return (
    <div className="stack">
      {recovery ? <RecoveryForm /> : (
        <>
          <p className="muted">Your account needs your passkey: your face, fingerprint or PIN. Is it on another device? Choose that in the window your browser opens and scan the QR code.</p>
          {error && <p role="alert" className="error">{error}</p>}
          <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void go()}>{busy ? "Waiting for your passkey…" : "Use my passkey"}</button>
        </>
      )}
      <button className="link-button" type="button" onClick={() => setRecovery((v) => !v)}>{recovery ? "Use my passkey" : "Lost your passkey? Use a recovery code"}</button>
    </div>
  );
}
