"use client";

import { useEffect, useRef, useState } from "react";
import { StatusPill } from "../../components/status-pill";
import type { Tone } from "../../components/status-tone";

type ToSend = { id: string; itemId: string; code: string; itemName: string; title: string; version: number; publishedVersion: number; pageTitle: string; pageUrl: string; spaceKey: string; direction: "from_confluence" | "to_confluence" | "both"; state: "send" | "receive" | "conflict" | "gone"; pageVersion: number | "missing" | null };
type Refresh = { action: "unchanged" | "update" | "gone"; why: string; localEdits: boolean; excerpt: string; truncated: boolean; lost: string[]; notes: string[]; confirm: string };
type Preview = { action: "create" | "update" | "none" | "conflict" | "gone"; why: string; title: string; notes: string[]; confirm: string };
/** Something asked for that does not exist yet: a page to create from a document, or a document to create from a page. */
export type ConfluenceRequestRow =
  | { kind: "publish"; key: string; documentId: string; itemId: string; code: string; itemName: string; title: string; pageTitle: string; spaceKey: string | null; parentUrl: string | null; mode: "once" | "sync" }
  | { kind: "import"; key: string; itemId: string; code: string; itemName: string; pageUrl: string; docKind: string | null; mode: "once" | "sync"; direction: string };
type Asked = { loading?: boolean; busy?: boolean; error?: string; done?: string; title?: string; excerpt?: string; notes?: string[]; confirm?: string; why?: string };
type Row = { preview?: Preview; refresh?: Refresh; loading?: boolean; busy?: boolean; error?: string; done?: string };

const PREVIEW_AT_ONCE = 3;

/** The word and colour of a row's pill: the direction in words and an arrow. */
const pillOf = (d: ToSend, done: boolean): { word: string; tone: Tone } =>
  done ? { word: "Updated", tone: "good" }
    : d.state === "receive" ? { word: "Confluence → PV", tone: "info" }
    : d.state === "conflict" ? { word: "Conflict", tone: "bad" }
    : d.state === "gone" ? { word: "Page gone", tone: "bad" }
    : { word: "PV → Confluence", tone: "info" };

/** What can be applied for a row once its preview is in: the update itself, never a conflict, a missing page or a document that was also edited here. */
const canApply = (d: ToSend, r: Row): boolean =>
  d.state === "send" ? r.preview?.action === "update"
    : d.state === "receive" ? r.refresh?.action === "update" && !r.refresh.localEdits
    : false;

const sideOf = (d: ToSend): string => (d.direction === "both" ? "both ways" : d.direction === "from_confluence" ? "read from Confluence" : "written to Confluence");
const whyOf = (d: ToSend): string =>
  d.state === "send" ? `The page holds version ${d.publishedVersion}; the document is at version ${d.version}.`
    : d.state === "receive" ? `The page is at version ${d.pageVersion}, newer than the document’s last update from it.`
    : d.state === "conflict" ? `The document is at version ${d.version} (page written from ${d.publishedVersion}) and the page is at version ${d.pageVersion}.`
    : "The page was deleted or can no longer be seen.";

/**
 * Confluence in the Sync screen (issues #693, #714, #808): documents kept up to date with a Confluence page that need something: to SEND (the document is newer than the
 * page), to RECEIVE (the page is newer, for a link that reads or goes both ways) or a CONFLICT (both changed). Each preview is read by itself; the screen's one button
 * applies the ticked ones, each with the token of its own preview. No commercial-text warning here (decision 2026-12-26-sync-one-review-screen); the document's own
 * publish dialog keeps it. A conflict or a deleted page is left to the document's menu, where the person can choose what to do.
 */
export function useConfluenceSync(itemIds: string[], enabled: boolean) {
  const [docs, setDocs] = useState<ToSend[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [applying, setApplying] = useState(false);
  const [fetching, setFetching] = useState(true);
  const asks = itemIds.length > 0 && itemIds.length <= 200;
  const asked = useRef(new Set<string>());
  const [requests, setRequests] = useState<ConfluenceRequestRow[]>([]);
  const [answers, setAnswers] = useState<Record<string, Asked>>({});

  useEffect(() => {
    let live = true;
    if (!enabled) return;
    if (!asks) return;
    void fetch(`/api/confluence/to-send?items=${itemIds.map(encodeURIComponent).join(",")}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { available?: boolean; documents?: ToSend[]; requests?: ConfluenceRequestRow[] } | null) => { if (live && j?.available) { setDocs(j.documents ?? []); setRequests(j.requests ?? []); } })
      .catch(() => { /* the tracker part of the sync works without it */ })
      .finally(() => { if (live) setFetching(false); });
    return () => { live = false; };
  }, [itemIds, enabled, asks]);

  const set = (id: string, patch: Row) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
  const call = async (id: string, body: Record<string, unknown>) => {
    try {
      const r = await fetch(`/api/documents/${id}/confluence`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "sync", ...body }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; preview?: Preview; refresh?: Refresh; done?: { message: string } };
      if (!r.ok) { set(id, { busy: false, loading: false, error: j.error ?? "That did not work. Nothing was written." }); return null; }
      return j;
    } catch { set(id, { busy: false, loading: false, error: "Product Velocity could not be reached. Nothing was written." }); return null; }
  };

  // the preview of every row that can be updated is read as soon as the list is known (a few at a time), so the person ticks with the result in front of them
  useEffect(() => {
    const todo = docs.filter((d) => (d.state === "send" || d.state === "receive") && !asked.current.has(d.id));
    if (todo.length === 0) return;
    for (const d of todo) asked.current.add(d.id);
    setRows((r) => ({ ...r, ...Object.fromEntries(todo.map((d) => [d.id, { ...r[d.id], loading: true }])) }));
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const d = todo[next++]!;
        const j = await call(d.id, { action: d.state === "send" ? "preview" : "refresh-preview" });
        if (!j) continue;
        const row: Row = d.state === "send" ? { loading: false, ...(j.preview ? { preview: j.preview } : {}) } : { loading: false, ...(j.refresh ? { refresh: j.refresh } : {}) };
        setRows((r) => ({ ...r, [d.id]: { ...r[d.id], ...row } }));
        setPicked((p) => (d.id in p ? p : { ...p, [d.id]: canApply(d, row) }));
      }
    };
    void Promise.all(Array.from({ length: Math.min(PREVIEW_AT_ONCE, todo.length) }, worker));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `call` only sets state
  }, [docs]);

  const answer = (key: string, patch: Asked) => setAnswers((a) => ({ ...a, [key]: { ...a[key], ...patch } }));
  /** The preview (and, with its token, the confirmation) of one request, through the same route as the document's own dialog. */
  const ask = async (q: ConfluenceRequestRow, confirm?: string) => {
    const url = q.kind === "publish" ? `/api/documents/${q.documentId}/confluence` : "/api/documents/import-confluence";
    const body = q.kind === "publish"
      ? { action: confirm ? "publish" : "preview", mode: q.mode, title: q.pageTitle, ...(q.spaceKey ? { spaceKey: q.spaceKey } : {}), ...(q.parentUrl ? { parentUrl: q.parentUrl } : {}), ...(confirm ? { confirm } : {}) }
      : { action: confirm ? "import" : "preview", item: q.itemId, pageUrl: q.pageUrl, mode: q.mode, direction: q.direction, ...(q.docKind ? { kind: q.docKind } : {}), ...(confirm ? { confirm } : {}) };
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; preview?: { action?: string; why?: string; title: string; notes: string[]; excerpt?: string; confirm: string }; done?: { message: string } };
      if (!r.ok) { answer(q.key, { busy: false, loading: false, error: j.error ?? "That did not work. Nothing was written." }); return null; }
      return j;
    } catch { answer(q.key, { busy: false, loading: false, error: "Product Velocity could not be reached. Nothing was written." }); return null; }
  };
  useEffect(() => {
    // a request to publish that names no place cannot be previewed here: the person chooses it in the document's menu
    const todo = requests.filter((q) => (q.kind === "import" || q.spaceKey || q.parentUrl) && !asked.current.has(q.key));
    for (const q of todo) {
      asked.current.add(q.key);
      answer(q.key, { loading: true });
      void ask(q).then((j) => {
        const p = j?.preview;
        if (!p) return;
        const can = q.kind === "import" || p.action === "create" || p.action === "update";
        answer(q.key, { loading: false, title: p.title, notes: p.notes, ...(p.excerpt ? { excerpt: p.excerpt } : {}), ...(can ? { confirm: p.confirm } : { why: p.why ?? "Nothing can be published." }) });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ask` and `answer` only set state
  }, [requests]);
  // a new page or document is never ticked for the person
  const creating = requests.filter((q) => picked[q.key] && answers[q.key]?.confirm && !answers[q.key]?.done);

  const open = docs.filter((d) => !rows[d.id]?.done);
  const chosen = open.filter((d) => picked[d.id] && canApply(d, rows[d.id] ?? {}));

  const applyOne = async (d: ToSend) => {
    const r = rows[d.id] ?? {};
    set(d.id, { busy: true, error: "" });
    const j = d.state === "send"
      ? await call(d.id, { action: "publish", confirm: r.preview?.confirm })
      : await call(d.id, { action: "refresh", confirm: r.refresh?.confirm });
    if (j?.done) { set(d.id, { busy: false, done: j.done.message }); setPicked((p) => ({ ...p, [d.id]: false })); return true; }
    return false;
  };
  /** Applies the ticked pages, one at a time, each with the token of its own preview. True when at least one was written. */
  const apply = async () => {
    setApplying(true);
    let any = false;
    for (const d of chosen) if (await applyOne(d)) any = true;
    for (const q of creating) {
      answer(q.key, { busy: true, error: "" });
      const j = await ask(q, answers[q.key]!.confirm);
      if (j?.done) { answer(q.key, { busy: false, done: j.done.message }); setPicked((p) => ({ ...p, [q.key]: false })); any = true; }
    }
    setApplying(false);
    return any;
  };

  const loading = enabled && asks && (fetching || open.some((d) => (d.state === "send" || d.state === "receive") && (!rows[d.id] || rows[d.id]!.loading)) || Object.values(answers).some((a) => a.loading));
  const tick = (id: string, on: boolean) => setPicked((p) => ({ ...p, [id]: on }));
  return { docs, rows, picked, tick, open, chosen, requests, answers, creating, loading, applying, apply };
}
export type ConfluenceSync = ReturnType<typeof useConfluenceSync>;

/** True for a page that waits for the person's choice (both changed, or the page is gone). */
export const needsChoice = (d: ToSend) => d.state === "conflict" || d.state === "gone";

/** One document and its page, as a row of the Sync screen. `locked` while the screen is writing or done. */
export function ConfluenceRow({ d, sync, locked }: { d: ToSend; sync: ConfluenceSync; locked: boolean }) {
  const r = sync.rows[d.id] ?? {};
  const pill = pillOf(d, Boolean(r.done));
  const can = !r.done && canApply(d, r);
  const on = can && Boolean(sync.picked[d.id]);
  return (
            <li className={`sync-row${on ? " sync-row-on" : ""}`}>
              <label className="sync-row-main">
                <input type="checkbox" checked={on} disabled={!can || locked} aria-label={`Apply the update for ${d.code} ${d.title}`} onChange={(e) => sync.tick(d.id, e.target.checked)} />
                <span>
                  <strong>{d.code}</strong> {d.itemName} · {d.title} <span className="sync-tag">Confluence</span> <StatusPill value={pill.word} tone={pill.tone} />
                </span>
              </label>
              <div className="sync-row-body">
                <a href={d.pageUrl} target="_blank" rel="noopener noreferrer">{d.pageTitle || "the page"}</a>{" "}
                <span className="muted">(space {d.spaceKey}; {sideOf(d)}). {whyOf(d)}</span>
                {r.loading && <p role="status" className="muted">Reading the page…</p>}
                {r.done && <p role="status">{r.done}</p>}
                {r.error && <p role="alert" className="error">{r.error}</p>}
                {!r.done && (d.state === "conflict" || d.state === "gone") && <p className="muted">{d.state === "conflict" ? "Both sides changed, so you choose which to keep." : "Decide whether to make a new page or stop linking."} Open the document’s menu on the Spec tab (Confluence sync).</p>}
                {!r.done && r.preview && (
                  <>
                    <p><strong>{r.preview.action === "update" ? "The page will be updated." : r.preview.action === "none" ? "Nothing to publish" : r.preview.action === "conflict" ? "The page was changed in Confluence" : "The page is gone"}</strong>{r.preview.action === "update" ? "" : `: ${r.preview.why}`}</p>
                    {r.preview.notes.map((n) => <p key={n} className="muted">{n}</p>)}
                    {(r.preview.action === "conflict" || r.preview.action === "gone") && <p className="muted">Open the document’s menu on the Spec tab (Confluence sync) to decide what to do.</p>}
                  </>
                )}
                {!r.done && r.refresh && (
                  <>
                    <p><strong>{r.refresh.action === "update" ? "The document will be updated from the page." : r.refresh.action === "unchanged" ? "Nothing to update" : "The page is gone"}</strong>{r.refresh.action === "update" ? "" : `: ${r.refresh.why}`}</p>
                    {r.refresh.action === "update" && (
                      <details>
                        <summary>See the text that comes in</summary>
                        <pre className="import-excerpt" tabIndex={0} aria-label="The text that would come in (start)">{r.refresh.excerpt}{r.refresh.truncated ? "\n…" : ""}</pre>
                      </details>
                    )}
                    {r.refresh.lost.length > 0 && <p role="status" className="notice"><strong>Not carried over.</strong> {r.refresh.lost.join(" ")}</p>}
                    {r.refresh.notes.map((n) => <p key={n} className="muted">{n}</p>)}
                    {r.refresh.localEdits && r.refresh.action === "update" && <p role="alert" className="notice">The document was also changed here, so this is a conflict. Open the document’s menu on the Spec tab (Confluence sync) to choose which side to keep.</p>}
                  </>
                )}
              </div>
            </li>
  );
}

/** One request (a page to create, or a document to create from a page) as a row of the Sync screen. */
export function ConfluenceRequestItem({ q, sync, locked }: { q: ConfluenceRequestRow; sync: ConfluenceSync; locked: boolean }) {
  const a = sync.answers[q.key] ?? {};
  const can = !a.done && Boolean(a.confirm);
  const on = can && Boolean(sync.picked[q.key]);
  const what = q.kind === "publish" ? `Create the page for ${q.code} ${q.title}` : `Import the page for ${q.code}`;
  return (
    <li className={`sync-row${on ? " sync-row-on" : ""}`}>
      <label className="sync-row-main">
        <input type="checkbox" checked={on} disabled={!can || locked} aria-label={what} onChange={(e) => sync.tick(q.key, e.target.checked)} />
        <span>
          <strong>{q.code}</strong> {q.itemName} · {q.kind === "publish" ? `${q.title}: new page` : a.title ?? "a Confluence page"} <span className="sync-tag">Confluence</span> <StatusPill value={a.done ? "Created" : "Asked for"} tone={a.done ? "good" : "info"} />
        </span>
      </label>
      <div className="sync-row-body">
        {q.kind === "publish"
          ? <span className="muted">Page title “{q.pageTitle}”{q.spaceKey ? `, space ${q.spaceKey}` : q.parentUrl ? ", under the page named in the request" : ""}; {q.mode === "sync" ? "kept in step" : "published once"}.</span>
          : <span className="muted"><a href={q.pageUrl} target="_blank" rel="noopener noreferrer">The page</a> is copied into a new document, {q.mode === "sync" ? "kept in step" : "once"}.</span>}
        {q.kind === "publish" && !q.spaceKey && !q.parentUrl && <p className="muted">The request names no space. Choose it in the document’s menu on the Spec tab.</p>}
        {a.loading && <p role="status" className="muted">Reading Confluence…</p>}
        {a.done && <p role="status">{a.done}</p>}
        {a.why && <p className="muted">{a.why}</p>}
        {a.error && <p role="alert" className="error">{a.error}</p>}
        {!a.done && a.notes?.map((n) => <p key={n} className="muted">{n}</p>)}
        {!a.done && a.excerpt && (
          <details>
            <summary>See the text that comes in</summary>
            <pre className="import-excerpt" tabIndex={0} aria-label="The text that would come in (start)">{a.excerpt}</pre>
          </details>
        )}
      </div>
    </li>
  );
}
