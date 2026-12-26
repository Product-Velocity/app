"use client";

import { StatusPill } from "../../components/status-pill";
import { wroteGithub } from "@/lib/sync-wrote";
import type { PlanItem, PushItemResult, ReceiveItem, ReceiveStatus, ReceivedLine, SyncConflict } from "@/lib/github/push-types";

/** What came in for one initiative and how its conflicts were settled, kept for the row once it is written. */
export type ItemDetail = { tracker: string; received: ReceivedLine[]; settled: { label: string; kept: "pv" | "tracker" }[] };

export const nameOf = (tracker: string | undefined) => (tracker === "jira" ? "Jira" : "GitHub");
export const keyOf = (itemId: string, field: string) => `${itemId}:${field}`;

const WILL: Record<PlanItem["action"], (p: PlanItem) => string> = {
  create: (p) => (p.tracker === "jira" ? `Will create a new issue in the Jira project ${p.repo}` : `Will create a new issue in ${p.repo}`),
  update: (p) => (p.tracker === "jira" ? `Will update issue ${p.issueLabel} in Jira` : `Will update issue #${p.issueNumber} in ${p.repo}`),
  unchanged: () => "Already up to date: nothing to send",
  blocked: (p) => `Cannot send: ${p.reason}`,
};
const STATUS: Record<ReceiveStatus, string> = { in_step: "No updates", received: "Received", conflict: "Conflict to settle", not_on_github: "Not on GitHub", not_linked: "Not linked to Jira", follows: "No updates", missing: "Issue not found", error: "Could not check" };
const DID: Record<PushItemResult["outcome"], string> = { created: "Created", updated: "Updated", unchanged: "No change", missing: "Not sent", error: "Failed", blocked: "Not sent" };
const SHORT = 280;
const WHY: Record<SyncConflict["kind"], (label: string, where?: "board", tracker?: string) => string> = {
  github: (l, w, t = "GitHub") => `${l} was changed ${w ? "on the GitHub Project board" : `in ${t}`}. Product Velocity owns it, so nothing is overwritten until you choose.`,
  both: (l, w, t = "GitHub") => `${l} was changed in Product Velocity and ${w ? "on the GitHub Project board" : `in ${t}`}. Choose which one to keep.`,
  block: (_l, _w, t = "GitHub") => `The managed block was edited in ${t} and cannot be read field by field.`,
};

function Text({ text }: { text: string }) {
  if (text.length <= SHORT) return <pre className="push-body">{text || "(empty)"}</pre>;
  return <><pre className="push-body">{text.slice(0, SHORT)}…</pre><details><summary>Show full text</summary><pre className="push-body">{text}</pre></details></>;
}

const IssueLink = ({ label, number, url }: { label?: string | undefined; number?: number | null | undefined; url?: string | null | undefined }) =>
  url && (label || number) ? <> · <a href={url} target="_blank" rel="noreferrer">{label ? `issue ${label}` : `issue #${number}`}</a></> : null;

type Props = {
  r: ReceiveItem;
  plan: PlanItem | undefined;
  sends: boolean;
  ticked: boolean;
  onTick: (on: boolean) => void;
  choices: Record<string, "pv" | "github">;
  onChoose: (field: string, choice: "pv" | "github") => void;
  checking: boolean;
  retrying: string | null;
  onRecheck: () => void;
  /** Set once the person pressed the button: the row then shows what happened to it instead of what would happen. */
  done?: { results: PushItemResult[]; detail: ItemDetail | undefined; waiting: boolean; canRetry: boolean; onRetry: () => void } | undefined;
};

/** One initiative on the Sync screen (#808): what would happen before the button, what happened after it. */
export function SyncRow({ r, plan: p, sends, ticked, onTick, choices, onChoose, checking, retrying, onRecheck, done }: Props) {
  const tracker = nameOf(r.tracker);
  const conflicts = r.conflicts ?? [];
  const open = conflicts.filter((c) => !choices[keyOf(r.id, c.field)]).length;
  const keptTracker = conflicts.some((c) => choices[keyOf(r.id, c.field)] === "github");
  const direction = open > 0 ? null : sends && keptTracker ? "Both ways" : sends ? `PV → ${tracker}` : keptTracker ? `${tracker} → PV` : null;
  const problem = done?.results.some((x) => x.outcome === "error" || x.outcome === "missing" || x.outcome === "blocked") || p?.action === "blocked" || r.status === "error" || r.status === "missing";
  const sendsIssue = p?.action === "create" || p?.action === "update";
  return (
    <li className={problem ? "push-blocked" : undefined} data-item={r.code} {...(done ? { "data-result": r.code } : {})}>
      {!done && sends && open === 0 && <input type="checkbox" className="sync-pick" checked={ticked} aria-label={`Send ${r.code} ${r.name}`} onChange={(e) => onTick(e.target.checked)} />}
      <strong>{r.code}</strong> {r.name} <span className="sync-tag">{tracker}</span>
      {!done && direction && <> <StatusPill value={direction} tone="info" /></>}
      {!done && !direction && open === 0 && r.status !== "in_step" && r.status !== "follows" && <> <span className="push-pill">{STATUS[r.status]}</span></>}
      <IssueLink label={r.issueLabel} number={r.issueNumber} url={r.issueUrl} />
      {done ? (
        <>
          {done.results.length === 0 && <><br /><span className="muted">{done.waiting ? "Waiting to be written…" : open > 0 ? "No choice made: nothing was written. It comes back at the next sync." : sends && !ticked ? "Not ticked: nothing was applied or written." : "Nothing to write."}</span></>}
          {done.results.map((x, i) => (
            <span key={i} style={{ display: "block" }}>
              <strong>{DID[x.outcome]}</strong><IssueLink label={x.issueLabel} number={x.issueNumber} url={x.issueUrl} />
              {x.message && <><br /><span className="muted">{x.message}</span></>}
              {done.canRetry && x.outcome === "error" && <> <button type="button" className="btn" disabled={retrying != null} onClick={done.onRetry}>{retrying === r.id ? "Sending…" : "Try again"}</button></>}
              {done.detail && (
                <>
                  <span className="muted" style={{ display: "block" }}><strong>From {tracker} to Product Velocity:</strong>{" "}
                    {done.detail.received.length > 0 ? done.detail.received.map((l) => `${l.label} ${l.from ?? "empty"} → ${l.to ?? "empty"}`).join("; ") : "nothing came in"}
                    {done.detail.settled.length > 0 && <> · conflicts settled: {done.detail.settled.map((s) => `${s.label} (kept ${s.kept === "pv" ? "Product Velocity" : tracker})`).join(", ")}</>}
                  </span>
                  <span className="muted" style={{ display: "block" }}><strong>From Product Velocity to {tracker}:</strong>{" "}
                    {x.wrote && x.wrote.length > 0 ? x.wrote.join(", ") : x.outcome === "error" || x.outcome === "missing" || x.outcome === "blocked" ? "nothing was written" : x.outcome === "unchanged" ? "nothing to write, already up to date" : "written"}
                  </span>
                </>
              )}
            </span>
          ))}
        </>
      ) : (
        <>
          {r.message && <><br /><span className="muted">{r.message}</span></>}
          {r.status === "error" && !checking && <> <button type="button" className="btn" disabled={retrying === r.id} onClick={onRecheck}>{retrying === r.id ? "Checking…" : "Try again"}</button></>}
          {sends && open === 0 && !ticked && <><br /><span className="muted">{p?.action === "create" ? "Not ticked: no issue is created." : "Not ticked: nothing is applied or written for this initiative."}</span></>}
          {open > 0 && <><br /><span className="muted">Not chosen: nothing is written for this initiative, and it waits for the next sync.</span></>}
          {r.readOnly && <><br /><span className="muted">Follows this issue read-only: nothing to send.</span></>}
          {conflicts.map((c) => {
            const name = `choice-${r.id}-${c.field}`;
            const value = choices[keyOf(r.id, c.field)];
            return (
              <fieldset key={c.field} className="push-conflict">
                <legend><strong>Conflict · {c.label}</strong></legend>
                <p className="muted">{WHY[c.kind](c.label, c.where, tracker)}{c.note ? ` ${c.note}` : ""}</p>
                {c.kind !== "block" && (
                  <div className="push-sides">
                    <div><strong>Product Velocity</strong><Text text={c.pv} /></div>
                    <div><strong>{tracker}</strong><Text text={c.github} /></div>
                  </div>
                )}
                {c.kind === "block" && <p className="muted">{c.github}</p>}
                <label><input type="radio" name={name} checked={value === "pv"} disabled={c.pvPossible === false} onChange={() => onChoose(c.field, "pv")} /> Keep Product Velocity{c.pvPossible === false ? " (not possible)" : c.defaultChoice === "pv" ? " (default)" : ""}</label>{" "}
                <label><input type="radio" name={name} checked={value === "github"} disabled={c.githubPullable === false} onChange={() => onChoose(c.field, "github")} /> Keep {tracker}{c.githubPullable === false ? " (not possible)" : c.defaultChoice === "github" ? " (default)" : ""}</label>
              </fieldset>
            );
          })}
          {r.assigneeSend && (r.assigneeSend.add.length > 0 || r.assigneeSend.remove.length > 0) && (
            <><br /><strong>Assignees to send</strong>{" "}
              <span className="muted">{[...r.assigneeSend.add.map((l) => `add @${l}`), ...r.assigneeSend.remove.map((l) => `remove @${l}`)].join(", ")}</span></>
          )}
          {conflicts.filter((c) => choices[keyOf(r.id, c.field)] === "pv").map((c) => <span key={c.field} className="muted" style={{ display: "block" }}>{c.label}: Keep Product Velocity, replaces the text in {tracker}.</span>)}
          {p && (
            <>
              <br /><span className="muted">{WILL[p.action](p)}</span>
              {p.action === "update" && (
                <span className="sync-changes"><strong>Changes:</strong> {[...new Set([...(p.changes ?? []), ...conflicts.filter((c) => choices[keyOf(r.id, c.field)] === "pv").map((c) => c.label)])].join(", ") || "links, labels or other details"}</span>
              )}
              {p.epics && p.epics.length > 0 && (
                <><br /><strong>Epics under {p.action === "create" ? "the new issue" : "this issue"}:</strong>
                  <ul className="muted" style={{ margin: "2px 0 0 18px" }}>{p.epics.map((x) => <li key={x.key} className={x.will ? undefined : "muted"}>{x.text}</li>)}</ul></>
              )}
              {p.ready && <><br /><strong>Ready for build:</strong> <span className={p.ready.will ? undefined : "muted"}>{p.ready.text}{p.ready.will && p.tracker !== "jira" ? " (board Status, only while it is still at the start)" : ""}</span></>}
              {p.statusSync && <><br /><strong>Jira status:</strong> <span className={p.statusSync.will ? undefined : "muted"}>{p.statusSync.text}</span></>}
              {sendsIssue && (
                <details>
                  <summary>See what will be written</summary>
                  <p><strong>Writes:</strong> {(p.tracker === "jira" ? ["Name", "Description (Summary, Description, Hypothesis, Links, Files, Documents), as far as they changed", "Labels"] : wroteGithub({ title: p.title, block: p.block, labels: p.labels, milestone: p.milestone ?? null, board: p.board })).join(", ")}</p>
                  <p><strong>Title:</strong> {p.title}</p>
                  <p><strong>Labels:</strong> {p.labels.join(", ") || "(none)"}</p>
                  {p.milestone && <p><strong>Milestone:</strong> {p.milestone}</p>}
                  {p.board && (
                    <p>
                      <strong>Project board “{p.board.title}”:</strong>{" "}
                      {p.board.included ? (p.board.writes.length ? p.board.writes.map((w) => `${w.field} ${w.value}`).join(", ") : "added, no fields to set") : "not added"}
                      {p.board.included && p.board.children > 0 && ` Also adds ${p.board.children} child issue${p.board.children === 1 ? "" : "s"} (epics and tasks) to the board.`}
                      {p.board.notes.map((n) => <span key={n} className="muted"> {n}</span>)}
                    </p>
                  )}
                  {p.filesNote && <p role="note" className="muted">{p.filesNote}</p>}
                  {(p.notes ?? []).map((n) => <p key={n} role="note" className="muted">{n}</p>)}
                  <p className="muted">Labels starting with “pv:” are managed here: new ones are added and ones that no longer apply are removed. Any other label is never touched.</p>
                  <pre className="push-body">{p.block}</pre>
                </details>
              )}
            </>
          )}
        </>
      )}
    </li>
  );
}
