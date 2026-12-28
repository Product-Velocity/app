"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { afterChange, DOCUMENT_STATUS, mayChange, type DocumentChange, type DocumentOutcome, type DocumentRights, type DocumentRow, type DocumentStatus } from "./rules";

export type ProfileLine = { state: "none" | "draft" | "confirmed"; aiDraft: boolean; updated: string | null; version: number | null };
type Filter = "all" | "ai" | DocumentStatus;

const FILTERS: { id: Filter; label: string }[] = [{ id: "all", label: "All" }, { id: "ai", label: "AI drafts" }, { id: "draft", label: "Draft" }, { id: "in_review", label: "In review" }, { id: "approved", label: "Approved" }];
const BULK: { change: DocumentChange; label: string }[] = [{ change: "accept", label: "Accept" }, { change: "in_review", label: "Send to review" }, { change: "draft", label: "Back to draft" }, { change: "approved", label: "Approve" }];
const DONE: Record<DocumentChange, string> = { accept: "accepted", draft: "back in draft", in_review: "in review", approved: "approved" };
const PROFILE = { none: "Not set up", draft: "Draft", confirmed: "Confirmed" } as const;
const STATUSES = ["draft", "in_review", "approved"] as const;
const TONE: Record<string, string> = { draft: "tone-neutral", in_review: "tone-risk", approved: "tone-good", confirmed: "tone-good", none: "tone-neutral" };
const matches = (d: DocumentRow, f: Filter) => f === "all" || (f === "ai" ? d.aiDraft : d.status === f);

/** The documents of the workspace in a grid like Members (issue #836): filters with counts, search, tick boxes with a bulk bar, and the actions in the row. */
export function DocumentsGrid({ rows: given, profile, rights, change, tools }: {
  rows: DocumentRow[]; profile: ProfileLine; rights: DocumentRights & { isAdmin: boolean };
  /** the server action; the test page passes its own */ change: (ids: string[], change: DocumentChange) => Promise<DocumentOutcome>;
  /** a button at the end of the toolbar */ tools?: ReactNode;
}) {
  const [rows, setRows] = useState(given);
  const [seen, setSeen] = useState(given);
  if (seen !== given) { setSeen(given); setRows(given); } // the server sent fresh rows
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const head = useRef<HTMLInputElement>(null);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((d) => matches(d, filter) && (!q || `${d.title} ${d.kind}`.toLowerCase().includes(q))), [rows, filter, q]);
  const showProfile = filter === "all" && (!q || "company profile".includes(q));
  const confluence = rows.some((d) => d.confluence);
  const chosen = shown.filter((d) => picked.has(d.id)); // only what is on screen, so a filter never hides what an action will touch
  const all = shown.length > 0 && chosen.length === shown.length;
  useEffect(() => { if (head.current) head.current.indeterminate = !all && chosen.length > 0; }, [all, chosen.length]);

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  function apply(targets: DocumentRow[], what: DocumentChange) {
    const before = new Map(targets.filter((d) => mayChange(d, what, rights)).map((d) => [d.id, d]));
    if (before.size === 0) return;
    setRows((list) => list.map((d) => (before.has(d.id) ? afterChange(d, what) : d)));
    setMessage({ error: false, text: "Saving…" });
    start(async () => {
      const r = await change([...before.keys()], what).catch((): DocumentOutcome => ({ ok: false, error: "We could not reach the server. Try again." }));
      const ok = new Set(r.ok ? r.changed : []);
      setRows((list) => list.map((d) => (before.has(d.id) && !ok.has(d.id) ? before.get(d.id)! : d)));
      const missed = before.size - ok.size;
      if (!r.ok) setMessage({ error: true, text: r.error });
      else setMessage({ error: missed > 0, text: `${ok.size === 1 ? `“${before.get([...ok][0]!)!.title}” is` : `${ok.size} documents are`} ${DONE[what]}.${missed > 0 ? ` ${missed} could not be changed; reload the page to see why.` : ""}` });
      if (r.ok) setPicked(new Set());
    });
  }

  return (
    <div className="stack">
      <div className="members-toolbar" role="toolbar" aria-label="Filter documents">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className={`chip${filter === f.id ? " chip-on" : ""}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label} <span className="muted">{rows.filter((d) => matches(d, f.id)).length}</span>
          </button>
        ))}
        <input type="search" aria-label="Search documents" placeholder="Search name or type" value={query} onChange={(e) => setQuery(e.target.value)} className="members-search" />
        {tools}
      </div>

      {rights.canEdit && chosen.length > 0 && (
        <div className="bulk-bar" role="region" aria-label="Batch actions" onKeyDown={(e) => { if (e.key === "Escape") setPicked(new Set()); }}>
          <span className="bulk-count">{chosen.length} selected</span>
          <span className="bulk-sep" />
          {BULK.map((b) => {
            const n = chosen.filter((d) => mayChange(d, b.change, rights)).length;
            return n > 0 && <button key={b.change} type="button" className="bulk-btn" disabled={busy} onClick={() => apply(chosen, b.change)}>{b.label}{n < chosen.length ? ` (${n})` : ""}</button>;
          })}
          <button type="button" className="bulk-link" onClick={() => setPicked(new Set())}>Clear selection</button>
        </div>
      )}

      <div role="status" aria-live="polite">{message && <p className={message.error ? "notice notice-error" : "notice"}>{message.text}</p>}</div>

      <div className="card members-card">
        <table className="table members-table docs-grid" aria-label="Workspace documents">
          <thead>
            <tr>
              {rights.canEdit && <th scope="col" className="col-check"><input ref={head} type="checkbox" aria-label="Select all shown documents" checked={all} onChange={() => setPicked(all ? new Set() : new Set(shown.map((d) => d.id)))} /></th>}
              <th scope="col">Document</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Version</th>
              {confluence && <th scope="col">Confluence</th>}
              <th scope="col">Updated</th>
              {rights.canEdit && <th scope="col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {showProfile && (
              <tr>
                {rights.canEdit && <td className="col-check" />}
                <td><Link href="/settings/company-profile"><strong>Company profile</strong></Link></td>
                <td>What Claude knows about your company</td>
                <td><span className={`pill ${TONE[profile.state]}`}>{PROFILE[profile.state]}</span></td>
                <td>{profile.version ?? <span className="muted">—</span>}</td>
                {confluence && <td><span className="muted">—</span></td>}
                <td>{profile.updated ?? <span className="muted">—</span>}</td>
                {rights.canEdit && <td>{rights.isAdmin && profile.state !== "confirmed" && <Link className="btn btn-sm" href="/settings/company-profile">{profile.state === "none" ? "Set up" : "Review"}</Link>}</td>}
              </tr>
            )}
            {shown.map((d) => (
              <tr key={d.id} aria-selected={picked.has(d.id)} className={picked.has(d.id) ? "row-selected" : undefined}>
                {rights.canEdit && <td className="col-check"><input type="checkbox" aria-label={`Select ${d.title}`} checked={picked.has(d.id)} onChange={() => toggle(d.id)} /></td>}
                <td><Link href={`/documents/${d.id}`}><strong>{d.title}</strong></Link>{d.aiDraft && <> <span className="pill tone-info">AI draft</span></>}</td>
                <td>{d.kind}</td>
                <td>
                  {STATUSES.some((s) => mayChange(d, s, rights)) ? (
                    <select aria-label={`Status of ${d.title}`} value={d.status} disabled={busy} onChange={(e) => apply([d], e.target.value as DocumentStatus)}>
                      {STATUSES.filter((s) => s === d.status || mayChange(d, s, rights)).map((s) => <option key={s} value={s}>{DOCUMENT_STATUS[s]}</option>)}
                    </select>
                  ) : <span className={`pill ${TONE[d.status]}`}>{DOCUMENT_STATUS[d.status]}</span>}
                </td>
                <td>{d.version}</td>
                {confluence && <td>{d.confluence ?? <span className="muted">—</span>}</td>}
                <td>{d.updated}</td>
                {rights.canEdit && (
                  <td>
                    <div className="setting-buttons">
                      {mayChange(d, "accept", rights) && <button type="button" className="btn btn-sm" disabled={busy} title="Take this AI draft as your own" aria-label={`Accept ${d.title}`} onClick={() => apply([d], "accept")}>Accept</button>}
                      {mayChange(d, "approved", rights) && <button type="button" className="btn btn-sm" disabled={busy} aria-label={`Approve ${d.title}`} onClick={() => apply([d], "approved")}>Approve</button>}
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {shown.length === 0 && !showProfile && <tr><td colSpan={8} className="muted">No documents match.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length === 0
        ? <p>No documents yet. Ask your AI assistant for <code>pv-vision</code>, <code>pv-strategy</code> or <code>pv-northstar</code>, and the draft appears here.</p>
        : rights.canEdit && <p className="hint">Accept takes an AI draft as your own. Approving needs the Approver permission, and a later change to the text sends the document back to review.</p>}
    </div>
  );
}
