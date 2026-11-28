"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { MarkdownPreview } from "@/features/portfolio/markdown-preview";
import { METHODS, NEXT_STATE, STATE_LABEL, voterStartCopy, type Method, type SessionState } from "@/lib/alignment";
import { MAILING_STATE_LABEL, participantState } from "@/lib/alignment-mail";
import { stripBusinessLineFromSummary, type CardRow } from "@/lib/voter-card";
import { VoterStartPanel } from "@/app/a/[token]/voter-start";
import { changeState, openAndStartMailing, removeParticipant, startMailing } from "../actions";
import { ParticipantsForm, type AddParticipantsAction } from "./participants-form";
import { SettingsForm, type EditableSession, type SaveSettingsAction } from "./settings-form";

export type StepId = "setup" | "preview" | "launch";

export type ShownInitiative = {
  id: string | null;
  name: string | null;
  summary: string | null;
  value: string | null;
  more: CardRow[];
};

export type SessionPerson = {
  id: string;
  email: string | null;
  name: string | null;
  group_id: string;
  invited_at: string | null;
  email_status: string;
  email_error: string | null;
  consent_at: string | null;
  unsubscribed_at: string | null;
  removed_at: string | null;
  voted: boolean;
};

export type SessionMailing = {
  id: string;
  kind: string;
  status: string;
  sent_count: number;
  failed_count: number;
  created_at: string;
};

export type SessionActions = {
  saveSettings?: SaveSettingsAction;
  addParticipants?: AddParticipantsAction;
  changeState?: (form: FormData) => void | Promise<void>;
  removeParticipant?: (form: FormData) => void | Promise<void>;
  startMailing?: (form: FormData) => void | Promise<void>;
  openAndStartMailing?: (form: FormData) => void | Promise<void>;
};

const TONE: Record<SessionState, "ok" | "warn" | "off"> = {
  draft: "off",
  open: "ok",
  closed: "warn",
  archived: "off",
};

function VoteControlsPreview({ method, coinsMax }: { method: Method; coinsMax: number }) {
  if (method === "moscow") {
    return (
      <div className="al-preview-votes" aria-hidden="true">
        {["Must", "Should", "Could", "Won't"].map((c) => (
          <span key={c} className="al-preview-vote-chip">{c}</span>
        ))}
      </div>
    );
  }
  if (method === "coins") {
    return (
      <div className="al-preview-votes" aria-hidden="true">
        <span className="al-preview-vote-chip">−5</span>
        <span className="al-preview-vote-chip">0 coins · max {coinsMax}</span>
        <span className="al-preview-vote-chip">+5</span>
      </div>
    );
  }
  if (method === "ice") {
    return (
      <div className="al-preview-votes" aria-hidden="true">
        <span className="al-preview-vote-chip">Impact 1–10</span>
        <span className="al-preview-vote-chip">Confidence 1–10</span>
        <span className="al-preview-vote-chip">Ease 1–10</span>
      </div>
    );
  }
  return (
    <div className="al-preview-votes" aria-hidden="true">
      <span className="al-preview-vote-chip">Pick for top 5</span>
    </div>
  );
}

function subscribeHash(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

const getHashSnapshot = () => (typeof window !== "undefined" ? window.location.hash : "");
const getServerHashSnapshot = () => "";

export function SessionSteps({
  state,
  session,
  shown,
  isAdmin,
  brandAvailable,
  brandName,
  brandVars,
  people,
  mailings,
  initialStep,
  notice,
  errorNotice,
  basePath,
  actions,
}: {
  state: SessionState;
  session: EditableSession;
  shown: ShownInitiative[];
  isAdmin: boolean;
  brandAvailable: boolean;
  brandName: string | null;
  brandVars?: Record<string, string> | null;
  people: SessionPerson[];
  mailings: SessionMailing[];
  initialStep: StepId;
  notice?: string | null;
  errorNotice?: string | null;
  basePath?: string;
  actions?: SessionActions;
}) {
  const canLaunch = isAdmin && state !== "archived";
  const normalizeStep = useCallback(
    (candidate: StepId): StepId => {
      if (!isAdmin) return "preview";
      if (candidate === "launch" && !canLaunch) return "preview";
      return candidate;
    },
    [isAdmin, canLaunch],
  );

  const hash = useSyncExternalStore(subscribeHash, getHashSnapshot, getServerHashSnapshot);
  const [chosenStep, setChosenStep] = useState<StepId | null>(null);
  const step: StepId = chosenStep ?? (hash === "#participants" && canLaunch ? "launch" : normalizeStep(initialStep));
  const [previewMode, setPreviewMode] = useState<"cards" | "start">("cards");

  const goStep = useCallback(
    (next: StepId) => {
      const target = normalizeStep(next);
      setChosenStep(target);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("step", target);
        if (target !== "launch" && url.hash === "#participants") url.hash = "";
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    },
    [normalizeStep],
  );

  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === "#participants" && canLaunch) {
        setChosenStep("launch");
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [canLaunch]);

  const method = METHODS.find((m) => m.value === session.method) ?? METHODS[0]!;
  const methodKey = method.value as Method;
  const next = NEXT_STATE[state];
  const base = basePath ?? `/alignment/${session.id}`;
  const resultsHref = `${base}/results`;
  const mailHref = (mid: string) => `${base}/mail/${mid}`;

  const activePeople = people.filter((p) => !p.removed_at);
  const count = (f: (p: SessionPerson) => boolean) => activePeople.filter(f).length;
  const invitedCount = count((p) => !!p.invited_at);
  const joinedCount = count((p) => !!p.consent_at);
  const votedCount = count((p) => p.voted);
  const uninvitedCount = count((p) => !p.invited_at && !["bounced", "complained"].includes(p.email_status));
  const remindableCount = count((p) => !!p.invited_at && !p.voted && !p.unsubscribed_at);
  const unreachableCount = count((p) => ["bounced", "complained", "failed"].includes(p.email_status));
  const groupName = (gid: string) => session.groups.find((g) => g.id === gid)?.name ?? gid;
  const draftInvite = mailings.find((m) => m.kind === "invitation" && m.status === "draft") ?? null;

  const doChangeState = actions?.changeState ?? changeState;
  const doRemoveParticipant = actions?.removeParticipant ?? removeParticipant;
  const doStartMailing = actions?.startMailing ?? startMailing;
  const doOpenAndStart = actions?.openAndStartMailing ?? openAndStartMailing;

  const startCopy = voterStartCopy(methodKey, {
    itemCount: Math.max(1, shown.length),
    coinsTotal: session.coinsTotal,
    coinsMax: session.coinsMax,
  });

  const closesLabel = session.closesAt
    ? `Closes ${new Date(session.closesAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
    : null;

  return (
    <div className="al-session-shell">
      <section className="status-header" aria-label="Session status">
        <h1>{session.name}</h1>
        <span className={`status-pill status-${TONE[state]}`}>{STATE_LABEL[state]}</span>
        <ul className="status-chips">
          <li>{method.label}</li>
          <li>{shown.length} {shown.length === 1 ? "initiative" : "initiatives"}</li>
          {isAdmin && (
            <li>
              {activePeople.length} {activePeople.length === 1 ? "person" : "people"}
              {invitedCount > 0 ? ` (${votedCount} of ${invitedCount} voted)` : ""}
            </li>
          )}
          {closesLabel && <li>{closesLabel}</li>}
        </ul>
        {isAdmin && state === "draft" && step !== "launch" && (
          <button type="button" className="btn btn-primary status-next" onClick={() => goStep("launch")}>
            {uninvitedCount > 0 ? "Open & invite →" : "Add people & open →"}
          </button>
        )}
        {state !== "draft" && (
          <Link className="btn btn-primary status-next" href={resultsHref}>
            {state === "open" ? "See provisional results" : "See results"}
          </Link>
        )}
      </section>

      {notice && <p role="status" className="notice">{notice}</p>}
      {errorNotice && <p role="alert" className="error">{errorNotice}</p>}

      {isAdmin && (
        <nav aria-label="Session steps" className="sub-tabs">
          <button
            type="button"
            className={step === "setup" ? "sub-tab sub-tab-btn sub-tab-active" : "sub-tab sub-tab-btn"}
            aria-current={step === "setup" ? "step" : undefined}
            onClick={() => goStep("setup")}
          >
            <span className="sub-tab-n" aria-hidden="true">1</span>
            Setup
          </button>
          <button
            type="button"
            className={step === "preview" ? "sub-tab sub-tab-btn sub-tab-active" : "sub-tab sub-tab-btn"}
            aria-current={step === "preview" ? "step" : undefined}
            onClick={() => goStep("preview")}
          >
            <span className="sub-tab-n" aria-hidden="true">2</span>
            Preview ({shown.length})
          </button>
          {canLaunch && (
            <button
              type="button"
              className={step === "launch" ? "sub-tab sub-tab-btn sub-tab-active" : "sub-tab sub-tab-btn"}
              aria-current={step === "launch" ? "step" : undefined}
              onClick={() => goStep("launch")}
            >
              <span className="sub-tab-n" aria-hidden="true">3</span>
              People &amp; launch{activePeople.length > 0 ? ` (${activePeople.length})` : ""}
            </button>
          )}
          {state !== "draft" && (
            <Link className="sub-tab" href={resultsHref}>
              <span className="sub-tab-n" aria-hidden="true">{canLaunch ? 4 : 3}</span>
              Results
            </Link>
          )}
        </nav>
      )}

      {step === "setup" && isAdmin && (
        <SettingsForm
          brandAvailable={brandAvailable}
          locked={state !== "draft"}
          session={session}
          onNext={() => goStep("preview")}
          saveAction={actions?.saveSettings}
        />
      )}

      {step === "preview" && (
        <div className="stack">
          <div
            className="card stack"
            aria-label="Participant preview"
            style={(brandVars ?? undefined) as CSSProperties | undefined}
          >
            <div className="al-preview-bar">
              <div>
                <h2 className="al-sec-title">Preview as a participant</h2>
                <p className="hint">
                  {state === "draft"
                    ? "Live view of the initiatives as they are now; opening the session freezes a copy."
                    : "Fixed snapshot taken when the session opened."}{" "}
                  · {brandName ? `Branded as ${brandName}` : "Product Velocity branding"} ·{" "}
                  {session.consentRequired ? "Consent step on" : "No consent step (voters press Start voting)"}
                </p>
              </div>
              <div className="al-seg" role="group" aria-label="Preview screen">
                <button
                  type="button"
                  className="al-seg-btn"
                  aria-pressed={previewMode === "cards"}
                  onClick={() => setPreviewMode("cards")}
                >
                  Ballot cards ({shown.length})
                </button>
                <button
                  type="button"
                  className="al-seg-btn"
                  aria-pressed={previewMode === "start"}
                  onClick={() => setPreviewMode("start")}
                >
                  Start screen
                </button>
              </div>
            </div>

            {previewMode === "start" ? (
              <div className="al-preview-start">
                <p className="voter-eyebrow">{startCopy.eyebrow}</p>
                <h3>{session.name}</h3>
                <VoterStartPanel
                  method={methodKey}
                  itemCount={Math.max(1, shown.length)}
                  coinsTotal={session.coinsTotal}
                  coinsMax={session.coinsMax}
                  consentRequired={session.consentRequired}
                  retentionMonths={session.retention}
                  cta={
                    <div>
                      <span className="btn btn-primary" aria-hidden="true">
                        {session.consentRequired ? "I agree, start voting" : "Start voting"}
                      </span>
                    </div>
                  }
                />
              </div>
            ) : (
              <>
                <p className="muted">
                  <strong>{method.label}.</strong> {method.help}
                  {session.method === "coins"
                    ? ` Voters get ${session.coinsTotal} coins, at most ${session.coinsMax} on one initiative.`
                    : ""}
                </p>
                <ol className="al-preview-cards">
                  {shown.map((i, n) => {
                    const line = i.more.find((r) => r.label === "Business Line")?.value;
                    const summary = stripBusinessLineFromSummary(i.summary, line);
                    return (
                      <li key={i.id ?? n} className="al-preview-card">
                        <strong>{i.name ?? "Initiative"}</strong>
                        {i.more.length > 0 && (
                          <div className="admin-voter-pills">
                            {i.more.map((r) => (
                              <span key={r.label} className="admin-voter-pill">{r.pill ?? r.value}</span>
                            ))}
                          </div>
                        )}
                        {summary && <MarkdownPreview text={summary} />}
                        {i.value && <p className="muted">{i.value}</p>}
                        <VoteControlsPreview method={methodKey} coinsMax={session.coinsMax} />
                      </li>
                    );
                  })}
                </ol>
                <p className="hint">
                  Groups: {session.groups.map((g) => g.name).join(", ")} ·{" "}
                  {session.showResults
                    ? "Participants see the anonymous results after the session closes."
                    : "Participants do not see results."}
                </p>
              </>
            )}
          </div>

          {isAdmin && (
            <div className="al-step-foot">
              <div className="al-step-foot-left">
                <button type="button" className="btn" onClick={() => goStep("setup")}>
                  ← Back: Setup
                </button>
              </div>
              {canLaunch && (
                <div className="al-step-foot-right">
                  <button type="button" className="btn btn-primary" onClick={() => goStep("launch")}>
                    Next: People &amp; launch →
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {step === "launch" && canLaunch && (
        <div className="stack">
          <div className="card stack" id="participants">
            <h2 className="al-sec-title">Participants</h2>
            <p>
              <strong>{activePeople.length}</strong> {activePeople.length === 1 ? "person" : "people"} · {invitedCount} invited · {joinedCount} joined · {votedCount} voted
              {unreachableCount > 0 ? ` · ${unreachableCount} not reachable` : ""}
            </p>
            <p className="hint">
              Only admins see this list. It shows who voted, never what they answered; opening names is a separate, logged action. Participants see the anonymous results at most.
            </p>
            {state !== "closed" && (
              <ParticipantsForm sessionId={session.id} groups={session.groups} addAction={actions?.addParticipants} />
            )}
            {people.length > 0 && (
              <div className="table-wrap">
                <table className="table">
                  <caption className="sr-only">Participants</caption>
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      <th scope="col">Group</th>
                      <th scope="col">State</th>
                      <th scope="col"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((p) => {
                      const st = participantState(p);
                      return (
                        <tr key={p.id}>
                          <td>
                            {p.removed_at ? (
                              <span className="muted">Removed</span>
                            ) : (
                              <>
                                {p.name ? <strong>{p.name}</strong> : null}
                                {p.name ? " " : ""}
                                <span className={p.name ? "muted" : ""}>{p.email}</span>
                              </>
                            )}
                          </td>
                          <td>{groupName(p.group_id)}</td>
                          <td>
                            {st.label}
                            {p.unsubscribed_at ? " · no reminders" : ""}
                          </td>
                          <td>
                            {!p.removed_at && (
                              <form action={doRemoveParticipant}>
                                <input type="hidden" name="id" value={p.id} />
                                <input type="hidden" name="session" value={session.id} />
                                <button
                                  className="btn btn-danger-quiet"
                                  type="submit"
                                  aria-label={`Clear the personal data of ${p.name ?? p.email}`}
                                >
                                  Remove
                                </button>
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {state === "draft" && (
            <div className="card stack">
              <h2 className="al-sec-title">Open &amp; send invitations</h2>
              <div className="al-launch-box">
                <p>
                  <strong>Open the session before sending.</strong> Opening locks the settings and snapshots the {shown.length}{" "}
                  {shown.length === 1 ? "initiative" : "initiatives"} so participants can vote.
                </p>
                {uninvitedCount > 0 ? (
                  <div className="row-form">
                    <form action={doOpenAndStart}>
                      <input type="hidden" name="session" value={session.id} />
                      <button className="btn btn-primary" type="submit">
                        {draftInvite
                          ? `Open session & review draft invitation (${uninvitedCount})…`
                          : `Open session & write invitation (${uninvitedCount})…`}
                      </button>
                    </form>
                    <form action={doChangeState}>
                      <input type="hidden" name="id" value={session.id} />
                      <input type="hidden" name="to" value="open" />
                      <input type="hidden" name="step" value="launch" />
                      <button className="btn" type="submit">Open session without inviting yet</button>
                    </form>
                    {draftInvite ? (
                      <Link className="btn" href={mailHref(draftInvite.id)}>Edit draft before opening…</Link>
                    ) : (
                      <form action={doStartMailing}>
                        <input type="hidden" name="session" value={session.id} />
                        <input type="hidden" name="kind" value="invitation" />
                        <button className="btn" type="submit">Draft invitation before opening…</button>
                      </form>
                    )}
                  </div>
                ) : (
                  <div className="stack">
                    <p className="muted">
                      Add participants above to open the session and write your invitation in one step, or open the session now and add people afterwards.
                    </p>
                    <div>
                      <form action={doChangeState}>
                        <input type="hidden" name="id" value={session.id} />
                        <input type="hidden" name="to" value="open" />
                        <input type="hidden" name="step" value="launch" />
                        <button className="btn btn-primary" type="submit">Open the session</button>
                      </form>
                    </div>
                  </div>
                )}
              </div>
              {mailings.length > 0 && (
                <>
                  <h3 className="al-sec-title">Mailings</h3>
                  <ul className="plain-list stack">
                    {mailings.map((m) => (
                      <li key={m.id}>
                        <Link href={mailHref(m.id)}>{m.kind === "invitation" ? "Invitation" : "Reminder"}</Link> ·{" "}
                        {MAILING_STATE_LABEL[m.status] ?? m.status}
                        {m.status !== "draft" && m.status !== "cancelled"
                          ? ` · ${m.sent_count} sent${m.failed_count ? `, ${m.failed_count} not sent` : ""}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {state === "open" && (
            <div className="card stack">
              <h2 className="al-sec-title">Invitations &amp; reminders</h2>
              <p className="hint">
                Each participant receives a personal voting link. Nothing is sent until you review the text and confirm on the next screen.
              </p>
              <div className="row-form">
                {draftInvite && (
                  <Link className="btn btn-primary" href={mailHref(draftInvite.id)}>
                    Review &amp; send draft invitation…
                  </Link>
                )}
                <form action={doStartMailing}>
                  <input type="hidden" name="session" value={session.id} />
                  <input type="hidden" name="kind" value="invitation" />
                  <button
                    className={draftInvite ? "btn" : "btn btn-primary"}
                    type="submit"
                    disabled={uninvitedCount === 0}
                  >
                    {uninvitedCount > 0 ? `Write the invitation (${uninvitedCount})…` : "Write the invitation…"}
                  </button>
                </form>
                <form action={doStartMailing}>
                  <input type="hidden" name="session" value={session.id} />
                  <input type="hidden" name="kind" value="reminder" />
                  <button className="btn" type="submit" disabled={remindableCount === 0}>
                    {remindableCount > 0
                      ? `Remind people who have not voted (${remindableCount})…`
                      : "Remind people who have not voted…"}
                  </button>
                </form>
              </div>
              {mailings.length > 0 && (
                <>
                  <h3 className="al-sec-title">Mailings</h3>
                  <ul className="plain-list stack">
                    {mailings.map((m) => (
                      <li key={m.id}>
                        <Link href={mailHref(m.id)}>{m.kind === "invitation" ? "Invitation" : "Reminder"}</Link> ·{" "}
                        {MAILING_STATE_LABEL[m.status] ?? m.status}
                        {m.status !== "draft" && m.status !== "cancelled"
                          ? ` · ${m.sent_count} sent${m.failed_count ? `, ${m.failed_count} not sent` : ""}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {state !== "draft" && next && (
            <form action={doChangeState} className="card stack">
              <h2 className="al-sec-title">{next.label}</h2>
              <p className="muted">{next.confirm}</p>
              <input type="hidden" name="id" value={session.id} />
              <input type="hidden" name="to" value={next.to} />
              <input type="hidden" name="step" value="launch" />
              <div>
                <button className="btn" type="submit">{next.label}</button>
              </div>
            </form>
          )}

          <div className="al-step-foot">
            <div className="al-step-foot-left">
              <button type="button" className="btn" onClick={() => goStep("preview")}>
                ← Back: Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
