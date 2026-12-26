"use client";

import { useState, useTransition } from "react";
import { confirmEnrollment, makeRecoveryCodes, removeFactor, startEnrollment } from "./actions";

type Started = { factorId: string; qr: string; secret: string };
type Message = { kind: "error" | "ok"; text: string };

/** The authenticator app and its recovery codes. One component for on and off, so the new codes stay on screen when the page turns "on". */
export function TwoFactor({ factors, codesLeft, hasPasskey = false }: { factors: { id: string; name: string }[]; codesLeft: number | null; /** a passkey can have recovery codes too, when there is no app */ hasPasskey?: boolean }) {
  const [started, setStarted] = useState<Started | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, startTransition] = useTransition();
  const on = factors.length > 0;

  const start = () => startTransition(async () => {
    const r = await startEnrollment();
    if ("error" in r) setMessage({ kind: "error", text: r.error }); else { setMessage(null); setStarted(r); }
  });
  const confirm = (code: string) => startTransition(async () => {
    if (!started) return;
    const r = await confirmEnrollment(started.factorId, code);
    if (!r.ok) { setMessage({ kind: "error", text: r.error }); return; }
    setStarted(null); setCodes(r.codes);
    setMessage(r.codes ? { kind: "ok", text: "Two-factor sign-in is on." } : { kind: "error", text: "Two-factor sign-in is on, but the recovery codes could not be made. Make them below." });
  });
  const newCodes = () => {
    if ((codesLeft ?? 0) > 0 && !window.confirm("Make new recovery codes? The codes you saved before stop working.")) return;
    startTransition(async () => {
      const r = await makeRecoveryCodes();
      if (r.ok) { setCodes(r.codes); setMessage(null); } else setMessage({ kind: "error", text: r.error });
    });
  };
  const turnOff = (id: string) => {
    if (!window.confirm("Turn off two-factor sign-in? Your recovery codes stop working too.")) return;
    startTransition(async () => {
      const r = await removeFactor(id);
      if (r.ok) setCodes(null);
      setMessage(r.ok ? { kind: "ok", text: "Two-factor sign-in is off." } : { kind: "error", text: r.error });
    });
  };

  return (
    <div className="stack">
      {on ? (
        <p role="status"><strong>On.</strong> You will be asked for a code from your authenticator app when you sign in, except with a passkey, which already proves it is you.</p>
      ) : (
        <p><strong>Off.</strong> An authenticator app adds a code from your phone when you sign in with a password, an email link, Google or GitHub. A passkey needs no code.</p>
      )}

      {!on && !started && <div><button className="btn btn-primary" type="button" disabled={pending} onClick={start}>Set up authenticator app</button></div>}
      {!on && started && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); confirm(String(new FormData(e.currentTarget).get("code") ?? "")); }}>
          <p>Scan this QR code with an authenticator app (such as 1Password, Authy or Google Authenticator), then enter the 6-digit code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={started.qr} alt="QR code for your authenticator app" width={176} height={176} />
          <p className="muted">Cannot scan? Enter this key by hand: <code>{started.secret}</code></p>
          <div className="field">
            <label htmlFor="totp-code">Code from the app</label>
            <input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
          </div>
          <div><button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Checking…" : "Turn on"}</button></div>
        </form>
      )}

      {message && <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "error" : "success"}>{message.text}</p>}
      {codes && <NewCodes codes={codes} onDone={() => setCodes(null)} />}

      {(on || hasPasskey) && !started && !codes && (
        <>
          {codesLeft === null ? null : codesLeft > 0 ? (
            <p><strong>Recovery codes: {codesLeft} saved.</strong> If you lose your {on ? "phone" : "passkey"}, one of them lets you back in.</p>
          ) : (
            <p className="notice"><strong>You have no recovery codes.</strong> Without them, losing your {on ? "phone" : "passkey"} can mean asking an admin to let you back in.</p>
          )}
          <div className="row-actions">
            <button className={codesLeft === 0 ? "btn btn-primary" : "btn"} type="button" disabled={pending} onClick={newCodes}>{codesLeft === 0 ? "Make recovery codes" : "Make new recovery codes"}</button>{" "}
            {factors.map((f) => <button key={f.id} className="btn" type="button" disabled={pending} onClick={() => turnOff(f.id)}>Turn off ({f.name})</button>)}
          </div>
        </>
      )}
    </div>
  );
}

function NewCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } };
  const file = `data:text/plain;charset=utf-8,${encodeURIComponent(`Product Velocity recovery codes\nOne code lets you back in once if you lose your authenticator app or passkey.\n\n${text}\n`)}`;
  return (
    <section className="notice stack" aria-label="Your recovery codes">
      <p><strong>Save these recovery codes now. They are shown only this once.</strong> If you lose your phone or passkey, one code lets you back in to set up a new one. Keep them in your password manager or print them, not only on the phone itself.</p>
      <ul className="plain-list mono" style={{ columns: 2 }}>{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div>
        <button className="btn" type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>{" "}
        <a className="btn" href={file} download="product-velocity-recovery-codes.txt">Download</a>{" "}
        <button className="btn btn-primary" type="button" onClick={onDone}>I saved them</button>
      </div>
    </section>
  );
}
