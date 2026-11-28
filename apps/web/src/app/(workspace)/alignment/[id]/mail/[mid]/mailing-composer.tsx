"use client";

import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";
import { STATE_LABEL, type SessionState } from "@/lib/alignment";
import { buildParticipantEmail, MAILING_STATE_LABEL } from "@/lib/alignment-mail";
import { renderMacros } from "@/lib/email/registry/macros";
import { TAGLINE, type EmailBrand } from "@/lib/email/registry/layout";
import { firstNameOf } from "@/lib/founder-rules";
import { cancelMailing, confirmAndSend, continueSending, openSessionFromMailing, saveMailing } from "../../../actions";

export type MailingActions = {
  saveMailing?: (form: FormData) => void | Promise<void>;
  openSessionFromMailing?: (form: FormData) => void | Promise<void>;
  confirmAndSend?: (form: FormData) => void | Promise<void>;
  cancelMailing?: (form: FormData) => void | Promise<void>;
  continueSending?: (form: FormData) => void | Promise<void>;
};

const MACROS = ["{{firstname}}", "{{name}}", "{{session}}", "{{closes}}"] as const;

const whenText = (iso: string | null) =>
  iso
    ? `Voting closes on ${new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
      })} UTC.`
    : "";

export function MailingComposer({
  sessionId,
  sessionName,
  sessionStatus,
  closesAt,
  mailingId,
  kind,
  mailingStatus,
  recipientCount,
  sentCount,
  failedCount,
  initialSubject,
  initialBody,
  createdVia,
  emailBrand,
  notice,
  errorNotice,
  backHref,
  actions,
}: {
  sessionId: string;
  sessionName: string;
  sessionStatus: SessionState;
  closesAt: string | null;
  mailingId: string;
  kind: "invitation" | "reminder";
  mailingStatus: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  initialSubject: string;
  initialBody: string;
  createdVia?: string | null;
  emailBrand: EmailBrand | null;
  notice?: string | null;
  errorNotice?: string | null;
  backHref?: string;
  actions?: MailingActions;
}) {
  const uid = useId();
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [viewMode, setViewMode] = useState<"formatted" | "plain">("formatted");
  const [sampleNamed, setSampleNamed] = useState(true);
  const activeField = useRef<"subject" | "body">("body");
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const isDraft = mailingStatus === "draft";
  const dirty = subject !== initialSubject || body !== initialBody;
  const open = sessionStatus === "open";
  const left = Math.max(recipientCount - sentCount - failedCount, 0);

  const sampleName = sampleNamed ? "Alex Rivera" : null;
  const sampleLink = "https://productvelocity.app/a/your-personal-link";
  const sampleUnsub = kind === "reminder" ? "https://productvelocity.app/a/your-personal-link/unsubscribe" : null;

  const sample = useMemo(
    () =>
      buildParticipantEmail(
        { kind, subject, body },
        {
          name: sampleName,
          session: sessionName,
          closesAt,
          link: sampleLink,
          unsubscribe: sampleUnsub,
          brand: emailBrand,
        },
      ),
    [kind, subject, body, sampleName, sessionName, closesAt, sampleUnsub, emailBrand],
  );

  const resolvedParagraphs = useMemo(() => {
    const clean = body.replace(/\{\{\s*link\s*\}\}/gi, "").replace(/[ \t]+\n/g, "\n").trim();
    const resolved = renderMacros(
      clean,
      {
        firstname: sampleName ? firstNameOf(sampleName) : undefined,
        name: sampleName,
        session: sessionName,
        closes: whenText(closesAt),
        link: sampleLink,
      },
      "text",
    );
    return resolved.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  }, [body, sampleName, sessionName, closesAt]);

  const insertMacro = (macro: string) => {
    if (!isDraft) return;
    if (activeField.current === "subject" && subjectRef.current) {
      const el = subjectRef.current;
      const start = el.selectionStart ?? subject.length;
      const end = el.selectionEnd ?? subject.length;
      const next = `${subject.slice(0, start)}${macro}${subject.slice(end)}`.slice(0, 150);
      setSubject(next);
      requestAnimationFrame(() => {
        el.focus();
        const pos = Math.min(start + macro.length, next.length);
        el.setSelectionRange(pos, pos);
      });
      return;
    }
    const el = bodyRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const next = `${body.slice(0, start)}${macro}${body.slice(end)}`.slice(0, 4000);
    setBody(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const pos = Math.min(start + macro.length, next.length);
      el.setSelectionRange(pos, pos);
    });
  };

  const doSave = actions?.saveMailing ?? saveMailing;
  const doOpenSession = actions?.openSessionFromMailing ?? openSessionFromMailing;
  const doConfirm = actions?.confirmAndSend ?? confirmAndSend;
  const doCancel = actions?.cancelMailing ?? cancelMailing;
  const doContinue = actions?.continueSending ?? continueSending;

  const mailingTone = mailingStatus === "done" ? "ok" : mailingStatus === "cancelled" ? "off" : "warn";
  const btnBg = emailBrand?.color ?? "#2270ed";
  const btnFg = emailBrand?.onColor ?? "#ffffff";

  return (
    <div className="al-session-shell">
      <p className="al-back">
        <Link href={backHref ?? `/alignment/${sessionId}?step=launch`}>← {sessionName}</Link>
      </p>

      <section className="status-header" aria-label="Mailing status">
        <h1>{kind === "invitation" ? (isDraft ? "Write invitation" : "Invitation") : isDraft ? "Write reminder" : "Reminder"}</h1>
        <span className={`status-pill status-${mailingTone}`}>{MAILING_STATE_LABEL[mailingStatus] ?? mailingStatus}</span>
        <ul className="status-chips">
          <li>
            {recipientCount} {recipientCount === 1 ? "person" : "people"}
          </li>
          {mailingStatus !== "draft" && mailingStatus !== "cancelled" && (
            <li>
              {sentCount} sent{failedCount ? `, ${failedCount} not sent` : ""}
            </li>
          )}
          <li className={sessionStatus === "draft" ? "chip-warn" : undefined}>
            Session: {STATE_LABEL[sessionStatus]}
          </li>
        </ul>
      </section>

      {createdVia === "MCP" && (
        <p className="notice">An AI assistant drafted this text. Read it before you confirm: nothing is sent until you do.</p>
      )}
      {notice && <p role="status" className="notice">{notice}</p>}
      {errorNotice && <p role="alert" className="error">{errorNotice}</p>}

      <div className="al-split">
        <form action={doSave} className="card stack">
          <h2 className="al-sec-title">Message</h2>
          <input type="hidden" name="session" value={sessionId} />
          <input type="hidden" name="id" value={mailingId} />
          <fieldset disabled={!isDraft} className="stack">
            <div className="field">
              <label htmlFor={`${uid}-subject`}>Subject</label>
              <input
                ref={subjectRef}
                id={`${uid}-subject`}
                name="subject"
                value={subject}
                onFocus={() => {
                  activeField.current = "subject";
                }}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={150}
                required
              />
            </div>
            <div className="field">
              <label htmlFor={`${uid}-body`}>Message</label>
              <textarea
                ref={bodyRef}
                id={`${uid}-body`}
                name="body"
                rows={9}
                value={body}
                onFocus={() => {
                  activeField.current = "body";
                }}
                onChange={(e) => setBody(e.target.value)}
                maxLength={4000}
                required
              />
            </div>
            {isDraft && (
              <div className="al-macro-bar">
                <span className="hint">Insert placeholder:</span>
                {MACROS.map((m) => (
                  <button key={m} type="button" className="al-macro-btn" onClick={() => insertMacro(m)}>
                    {m}
                  </button>
                ))}
              </div>
            )}
            <p className="hint">
              Each person&rsquo;s personal voting button (&ldquo;Share your view&rdquo;) is added automatically below your message
              {kind === "reminder" ? ", with a link to stop reminders" : ""}. No tracking pixels are included.
            </p>
          </fieldset>
          {isDraft && (
            <div className="al-step-foot">
              <div className="al-step-foot-left">
                <button className="btn" type="submit">Save draft</button>
                {dirty && <span className="hint" role="status">Unsaved edits (saved automatically when you send)</span>}
              </div>
            </div>
          )}
        </form>

        <div className="card stack" aria-label="Email preview">
          <div className="al-preview-bar">
            <h2 className="al-sec-title">Preview as a participant</h2>
            <div className="al-seg" role="group" aria-label="Preview format">
              <button
                type="button"
                className="al-seg-btn"
                aria-pressed={viewMode === "formatted"}
                onClick={() => setViewMode("formatted")}
              >
                Formatted
              </button>
              <button
                type="button"
                className="al-seg-btn"
                aria-pressed={viewMode === "plain"}
                onClick={() => setViewMode("plain")}
              >
                Plain text
              </button>
            </div>
          </div>

          <div className="al-preview-bar">
            <span className="hint">Sample recipient:</span>
            <div className="al-seg" role="group" aria-label="Sample recipient">
              <button
                type="button"
                className="al-seg-btn"
                aria-pressed={sampleNamed}
                onClick={() => setSampleNamed(true)}
              >
                Alex Rivera
              </button>
              <button
                type="button"
                className="al-seg-btn"
                aria-pressed={!sampleNamed}
                onClick={() => setSampleNamed(false)}
              >
                No name on file
              </button>
            </div>
          </div>

          <div className="al-mail-envelope">
            <div>
              <span className="muted">To:</span>{" "}
              {sampleNamed ? "Alex Rivera <alex@example.com>" : "alex@example.com"}
            </div>
            <div>
              <span className="muted">Subject:</span> <strong>{sample.subject}</strong>
            </div>
          </div>

          {viewMode === "formatted" ? (
            <div className="al-mail-card">
              <div>
                {emailBrand ? (
                  emailBrand.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={emailBrand.logoUrl} alt={emailBrand.name} className="al-mail-logo" />
                  ) : (
                    <div className="al-mail-brand">{emailBrand.name}</div>
                  )
                ) : (
                  <div className="al-mail-brand">Product Velocity</div>
                )}
              </div>
              <h3>{sessionName}</h3>
              {resolvedParagraphs.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
              <div>
                <span className="al-mail-cta" style={{ background: btnBg, color: btnFg }}>
                  Share your view
                </span>
              </div>
              <div className="al-mail-foot">
                <span>This personal link is only for you — please do not forward it.</span>
                {kind === "reminder" && <span>Do not want reminders? Stop them here: {sampleUnsub}</span>}
                <span>
                  <strong style={{ color: "#111827" }}>{emailBrand ? emailBrand.name : "Product Velocity"}</strong>
                  {!emailBrand && <> · {TAGLINE}</>}
                </span>
              </div>
            </div>
          ) : (
            <pre className="mail-preview">{sample.text}</pre>
          )}
        </div>
      </div>

      {isDraft && (
        <div className="card stack">
          <h2 className="al-sec-title">{open ? "Confirm & send" : "Open session & send"}</h2>
          {sessionStatus === "draft" && (
            <div className="al-launch-box">
              <p>
                <strong>This session is still a draft.</strong> Opening locks its settings and snapshots the initiatives so participants can vote, then sends{" "}
                {recipientCount === 1 ? "this invitation" : `these ${recipientCount} invitations`} right away.
              </p>
              <div className="row-form">
                <form action={doConfirm}>
                  <input type="hidden" name="session" value={sessionId} />
                  <input type="hidden" name="id" value={mailingId} />
                  <input type="hidden" name="expected" value={recipientCount} />
                  <input type="hidden" name="open_first" value="1" />
                  <input type="hidden" name="subject" value={subject} />
                  <input type="hidden" name="body" value={body} />
                  <button className="btn btn-confirm" type="submit">
                    Open session, confirm and send to {recipientCount} {recipientCount === 1 ? "person" : "people"}
                  </button>
                </form>
                <form action={doOpenSession}>
                  <input type="hidden" name="session" value={sessionId} />
                  <input type="hidden" name="id" value={mailingId} />
                  <button className="btn" type="submit">Open session without sending yet</button>
                </form>
                <form action={doCancel}>
                  <input type="hidden" name="session" value={sessionId} />
                  <input type="hidden" name="id" value={mailingId} />
                  <button className="btn" type="submit">Cancel this mailing</button>
                </form>
              </div>
            </div>
          )}

          {open && (
            <>
              <p>
                This sends {recipientCount === 1 ? "1 email" : `${recipientCount} emails`} with each participant&rsquo;s personal voting link. Nothing is sent until you press the button.
              </p>
              <div className="row-form">
                <form action={doConfirm}>
                  <input type="hidden" name="session" value={sessionId} />
                  <input type="hidden" name="id" value={mailingId} />
                  <input type="hidden" name="expected" value={recipientCount} />
                  <input type="hidden" name="subject" value={subject} />
                  <input type="hidden" name="body" value={body} />
                  <button className="btn btn-confirm" type="submit">
                    Confirm and send to {recipientCount} {recipientCount === 1 ? "person" : "people"}
                  </button>
                </form>
                <form action={doCancel}>
                  <input type="hidden" name="session" value={sessionId} />
                  <input type="hidden" name="id" value={mailingId} />
                  <button className="btn" type="submit">Cancel this mailing</button>
                </form>
              </div>
            </>
          )}

          {sessionStatus !== "draft" && !open && (
            <>
              <p role="alert" className="error">
                This session is {sessionStatus}, so invitations can no longer be sent.
              </p>
              <div>
                <form action={doCancel}>
                  <input type="hidden" name="session" value={sessionId} />
                  <input type="hidden" name="id" value={mailingId} />
                  <button className="btn" type="submit">Cancel this mailing</button>
                </form>
              </div>
            </>
          )}
        </div>
      )}

      {(mailingStatus === "confirmed" || mailingStatus === "sending") && left > 0 && (
        <form action={doContinue} className="card stack">
          <input type="hidden" name="session" value={sessionId} />
          <input type="hidden" name="id" value={mailingId} />
          <p>{left} still to send.</p>
          <div>
            <button className="btn btn-primary" type="submit">Continue sending</button>
          </div>
        </form>
      )}
    </div>
  );
}
