"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AI_TOOL_LABEL, DOC_KIND_LABEL, FIELD_BY_KEY, DOC_KINDS, MAX_DOC_CHARS, MAX_DOCS_PER_ITEM } from "@pv/domain";
import type { DocView, ReadRequestView } from "@/lib/documents";
import { MarkdownPreview } from "./markdown-preview";
import { RowIcon, RowMenu, ShareChip } from "./attachment-ui";
import { confluenceLine, confluenceStatus, shareLine, trackerLastSync, type TrackerShare } from "./share-state";
import { FilesControl, type FilesHandle } from "./files-control";
import { FieldRow, type FieldCtx } from "./item-fields";
import { PanelBlock, PanelSection } from "./panel-section";
import { LinksList, type LinksHandle } from "./links-list";
import { ConfluenceDialog } from "./confluence-dialog";
import { ConfluenceImportDialog } from "./confluence-import-dialog";
import { ConfluenceSyncDialog } from "./confluence-sync-dialog";
import { ConfluenceMergeDialog } from "./confluence-merge-dialog";
import { copyFormatted, copyMarkdown } from "./markdown-copy";

type Version = { version: number; saved_at: string; saved_via: string; ai_tool?: string | null; ai_model?: string | null; saved_by_name?: string | null };
/** "Claude (Claude Opus 5.5)": the AI tool from the connection and the model the assistant stated. */
const aiLabel = (tool?: string | null, model?: string | null) => (tool ? `${AI_TOOL_LABEL[tool] ?? tool}${model ? ` (${model})` : ""}` : null);
const STATUS_LABEL: Record<string, string> = { draft: "Draft", in_review: "In review", approved: "Approved" };

/**
 * The Spec tab: the documents of one initiative (the full PRD, requirements, research). Versioned Markdown that stays in Product Velocity:
 * it goes into the GitHub issue / Jira description as a link (a public page of its text) unless "Do not share" is chosen. Saves on leaving a box, keeps every version (restoring one is the undo), and never overwrites a newer save.
 */
export function DocumentsTab({ itemId, itemCode, canEdit, ctx, tracker = "GitHub", share }: { itemId: string; /** The tracker side of the chips: is there an issue, may we write to it, when did we last write (issue #714). */ share?: TrackerShare; /** The code (R-12) of the initiative: the address of a document's reading page. Without it there is no "Open full page". */ itemCode?: string; canEdit: boolean; ctx: FieldCtx; /** "GitHub" or "Jira": where this initiative is sent. */ tracker?: string }) {
  const [docs, setDocs] = useState<DocView[] | null>(null);
  const trackerShare: TrackerShare = share ?? { tracker, linked: true, writes: true, sentAt: null };
  // Confluence: whether this workspace can publish (its sign-in allows it), and the document whose dialog is open (issue #693)
  const [canConfluence, setCanConfluence] = useState(false);
  const [confluenceFor, setConfluenceFor] = useState<DocView | null>(null);
  // reading a Confluence page into a document (issue #693 slice A2): a new import (maybe from a link on the initiative), or a check of a document kept from a page
  const [importing, setImporting] = useState<{ pageUrl?: string; kind?: import("@pv/domain").DocKind; after?: "once" | "sync"; twoWay?: boolean } | null>(null);
  // open requests (a person's or Claude's) to read a page in; nothing is read until a person reviews the preview and confirms (issue #721)
  const [importRequests, setImportRequests] = useState<ReadRequestView[]>([]);
  const [refreshFor, setRefreshFor] = useState<DocView | null>(null);
  const [mergeFor, setMergeFor] = useState<DocView | null>(null); // merging the two texts of a document kept both ways (issue #721)
  const [syncFor, setSyncFor] = useState<DocView | null>(null); // the sync-direction dialog of a linked document (issue #714)
  // a link from the activity log opens the document: ?item=R-12&tab=spec&doc=<id>
  const [openId, setOpenId] = useState<string | null>(() => {
    const d = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("doc");
    return d && /^[0-9a-f-]{36}$/i.test(d) ? d : null;
  });
  const docPageHref = (docId: string) => `/portfolio/${encodeURIComponent(itemCode ?? "")}/documents/${docId}`;
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<"all" | "docs" | "files" | "links">("all");
  const [over, setOver] = useState(false);
  const filesRef = useRef<FilesHandle>(null);
  const linksRef = useRef<LinksHandle>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/documents?item=${encodeURIComponent(itemId)}`);
      if (!r.ok) throw new Error();
      const j = (await r.json()) as { documents: DocView[]; confluenceAvailable?: boolean; importRequests?: ReadRequestView[] };
      setDocs(j.documents);
      setImportRequests(j.importRequests ?? []);
      setCanConfluence(j.confluenceAvailable === true);
    } catch {
      setDocs([]);
      setError("Documents could not be loaded.");
    }
  }, [itemId]);
  useEffect(() => {
    let live = true;
    void fetch(`/api/documents?item=${encodeURIComponent(itemId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { documents: DocView[]; confluenceAvailable?: boolean; importRequests?: ReadRequestView[] }) => { if (live) { setDocs(d.documents); setCanConfluence(d.confluenceAvailable === true); setImportRequests(d.importRequests ?? []); } })
      .catch(() => { if (live) { setDocs([]); setError("Documents could not be loaded."); } });
    return () => { live = false; };
  }, [itemId]);

  const dismissImport = async (q: ReadRequestView) => {
    try {
      const r = await fetch("/api/documents/import-confluence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "dismiss", item: itemId, pageUrl: q.pageUrl }) });
      if (!r.ok) throw new Error();
      void load();
    } catch { setError("The request could not be removed."); }
  };
  const dismissRefresh = async (d: DocView) => {
    try {
      const r = await fetch(`/api/documents/${d.id}/confluence`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "dismiss-refresh" }) });
      if (!r.ok) throw new Error();
      void load();
    } catch { setError("The request could not be removed."); }
  };

  const create = async () => {
    setError(null);
    const r = await fetch("/api/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: itemId, kind: "prd", title: "PRD", body: "" }) });
    const body = (await r.json().catch(() => ({}))) as { document?: DocView; error?: string };
    if (!r.ok || !body.document) { setError(body.error ?? "The document could not be created."); return; }
    await load();
    setOpenId(body.document.id);
  };

  const setShared = async (d: DocView, shared: boolean) => {
    setError(null);
    const r = await fetch(`/api/documents/${d.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ shared }) });
    if (!r.ok) { setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The sharing could not be changed."); return; }
    setDocs((cur) => cur?.map((x) => (x.id === d.id ? { ...x, shared } : x)) ?? cur);
  };
  const removeDoc = async (d: DocView) => {
    if (!window.confirm(`Remove the document "${d.title}" and all its versions? This cannot be undone.`)) return;
    const r = await fetch(`/api/documents/${d.id}`, { method: "DELETE" });
    if (r.ok) { if (openId === d.id) setOpenId(null); await load(); } else setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The document could not be removed.");
  };

  if (!docs) return <p className="muted" role="status">Loading…</p>;
  const q = query.trim().toLowerCase();
  const shownDocs = q ? docs.filter((d) => `${d.title} ${DOC_KIND_LABEL[d.kind as keyof typeof DOC_KIND_LABEL] ?? d.kind}`.toLowerCase().includes(q)) : docs;
  const show = (t: "docs" | "files" | "links") => type === "all" || type === t;
  const inIssue = docs.filter((d) => !d.aiDraft && d.shared).length;
  const drafts = docs.filter((d) => d.aiDraft).length;
  const docsSummary = docs.length === 0 ? "None yet" : `${docs.length} · ${inIssue} in the ${tracker} issue${drafts > 0 ? ` · ${drafts} AI ${drafts === 1 ? "draft" : "drafts"} held back` : ""}`;
  const TYPES: ["all" | "docs" | "files" | "links", string][] = [["all", "All"], ["docs", "Documents"], ["files", "Files"], ["links", "Links"]];
  return (
    <div className={over ? "docs docs-over" : "docs"}
      onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { setOver(false); if (!canEdit || e.dataTransfer.files.length === 0) return; e.preventDefault(); void filesRef.current?.upload(Array.from(e.dataTransfer.files)); }}>
      <PanelBlock n={1} tone="tint" title="Spec status and add" note="Drop files anywhere on this tab">
      <div className="ip-quick-grid ip-spec-status">
        {(["ready_for_build", "ready_for_build_by", "agent_ready"] as const).map((k) => { const row = ctx.controller.row(itemId); const f = FIELD_BY_KEY[k]; return row && f ? <FieldRow key={k} f={f} row={row} ctx={ctx} /> : null; })}
      </div>
      <div className="docs-toolbar" role="search">
        <input type="search" value={query} placeholder="Search documents, files and links" aria-label="Search the documents, files and links of this initiative" onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape" && query) { setQuery(""); e.stopPropagation(); } }} />
        <span className="docs-types" role="group" aria-label="Show">
          {TYPES.map(([k, name]) => <button key={k} type="button" className={type === k ? "tool-btn tool-btn-on" : "tool-btn"} aria-pressed={type === k} onClick={() => setType(k)}>{name}</button>)}
        </span>
        {canEdit && (
          <RowMenu label="Add" triggerText="Add ▾" items={[
            { label: "Write a document", onSelect: () => void create(), hidden: docs.length >= MAX_DOCS_PER_ITEM },
            { label: "Upload files", onSelect: () => filesRef.current?.pick() },
            { label: "Import from Confluence…", onSelect: () => setImporting({}), hidden: !canConfluence || docs.length >= MAX_DOCS_PER_ITEM },
            { label: "Add a link", onSelect: () => { setType((t) => (t === "docs" || t === "files" ? "all" : t)); linksRef.current?.startAdd(); } },
          ]} />
        )}
      </div>
      <p className="muted docs-hint">Each entry goes into the {tracker} issue description as a link (documents and files open without a login) at the next send, unless its chip says it is not in the issue. The chip and the line under each entry say what will happen or when it was sent; nothing is written to a read-only project. Drag files onto this tab, paste an image or a web address. What builders need first goes in the Description on the Overview tab.</p>
      {error && <p role="alert" className="pf-error">{error}</p>}
      {canEdit && canConfluence && importRequests.map((q) => (
        <div key={q.pageUrl} role="status" className="notice">
          <strong>{q.requestedBy === "Claude" ? `Claude${q.aiModel ? ` (${q.aiModel})` : ""} asked for a Confluence page to be imported as a document.` : "A request to import a Confluence page is open."}</strong>{q.note ? ` “${q.note}”` : ""}{" "}
          <a href={q.pageUrl ?? "#"} target="_blank" rel="noopener noreferrer">The page</a>. Nothing is read until you review the preview and confirm.{" "}
          <button type="button" className="btn" onClick={() => setImporting({ ...(q.pageUrl ? { pageUrl: q.pageUrl } : {}), ...(q.docKind ? { kind: q.docKind as import("@pv/domain").DocKind } : {}), after: q.mode, twoWay: q.direction === "both" })}>Review…</button>{" "}
          <button type="button" className="btn" onClick={() => void dismissImport(q)}>Dismiss the request</button>
        </div>
      ))}
      </PanelBlock>
      {confluenceFor && <ConfluenceDialog doc={{ id: confluenceFor.id, title: confluenceFor.title, version: confluenceFor.version, aiDraft: confluenceFor.aiDraft }} onClose={() => setConfluenceFor(null)} onChanged={() => void load()} />}
      {importing && <ConfluenceImportDialog mode="import" itemId={itemId} prefill={importing} onClose={() => setImporting(null)} onChanged={() => void load()} />}
      {syncFor && <ConfluenceSyncDialog doc={{ id: syncFor.id, title: syncFor.title }} onClose={() => setSyncFor(null)} onChanged={() => void load()} onUpdatePage={() => { setConfluenceFor(syncFor); setSyncFor(null); }} onUpdateDocument={() => { setRefreshFor(syncFor); setSyncFor(null); }} onMerge={() => { setMergeFor(syncFor); setSyncFor(null); }} />}
      {mergeFor && <ConfluenceMergeDialog doc={{ id: mergeFor.id, title: mergeFor.title }} onClose={() => setMergeFor(null)} onChanged={() => void load()} />}
      {refreshFor && <ConfluenceImportDialog mode="refresh" itemId={itemId} doc={{ id: refreshFor.id, title: refreshFor.title }} onClose={() => setRefreshFor(null)} onChanged={() => void load()} />}
      <div className="ip-block-head ip-all-head"><span className="ip-badge" aria-hidden="true">2</span><h3>Documents, files and links</h3></div>
      {show("docs") && <PanelSection title="Documents" summary={docsSummary}>
        {docs.length === 0 && <p className="muted">No documents yet. Use Add, then Write a document.</p>}
        {docs.length > 0 && shownDocs.length === 0 && <p className="muted">No document matches.</p>}
        <ul className="entry-list">
          {shownDocs.map((d) => {
            const line = shareLine(trackerShare, { shared: d.shared, kind: "document", changedAt: d.updatedAt });
            const c = d.confluence;
            return (
            <li key={d.id} className="entry-row entry-doc" data-doc={d.title}>
              <RowIcon kind="doc" />
              <span className="entry-main">
                <button type="button" className="entry-name entry-name-btn" aria-expanded={openId === d.id} onClick={() => setOpenId(openId === d.id ? null : d.id)}>{d.title}</button>
                <span className="entry-meta">{DOC_KIND_LABEL[d.kind as keyof typeof DOC_KIND_LABEL] ?? d.kind} · version {d.version} · {STATUS_LABEL[d.status] ?? d.status}{d.aiDraft ? " · AI draft, needs review" : ""}{aiLabel(d.aiTool, d.aiModel) ? ` · written with ${aiLabel(d.aiTool, d.aiModel)}` : ""}</span>
                {/* one labelled line per place the document goes, each with its status, last sync time and (Confluence) the page link, so two chips never sit side by side unlabelled */}
                <span className="entry-dests">
                  {!d.aiDraft && (
                    <span className="entry-dest" data-dest={tracker}>
                      <span className="entry-dest-name">{tracker}</span>
                      <ShareChip line={line} tracker={tracker} name={d.title} disabled={!canEdit} onToggle={(on) => void setShared(d, on)} />
                      <span className="entry-dest-text">{line.tone !== "done" && `${line.detail} `}Last sync: {trackerLastSync(trackerShare)}</span>
                    </span>
                  )}
                  {c && (() => {
                    const st = confluenceStatus(c);
                    return (
                      <span className="entry-dest" data-dest="Confluence">
                        <span className="entry-dest-name">Confluence</span>
                        <span className="share-chip share-chip-on" title={confluenceLine(c)}>{st.chip}</span>
                        <span className="entry-dest-text">{st.lastLabel}: {st.last} · <a href={c.pageUrl} target="_blank" rel="noopener noreferrer">Open “{c.pageTitle || "page"}” in Confluence ↗</a></span>
                      </span>
                    );
                  })()}
                </span>
              </span>
              <span className="entry-actions">
              {d.aiDraft
                ? <span className="share-chip" title="A person accepts the AI draft first (open it, then Accept draft)">Held back: AI draft</span>
                : null}
              {d.publishRequest && !d.confluence?.linked && (
                <button type="button" className="share-chip" disabled={!canEdit} onClick={() => setConfluenceFor(d)} title={`${d.publishRequest.requestedBy} asked for this to be published to Confluence${d.publishRequest.note ? `: ${d.publishRequest.note}` : ""}. Nothing is sent until a person confirms.`}>
                  Publish requested{d.publishRequest.requestedBy === "Claude" ? " by Claude" : ""}
                </button>
              )}
              {d.refreshRequest && canEdit && (
                <button type="button" className="share-chip" onClick={() => setRefreshFor(d)} title={`${d.refreshRequest.requestedBy} asked for this document to be updated from its Confluence page${d.refreshRequest.note ? `: ${d.refreshRequest.note}` : ""}. Nothing is read until you review what comes in and confirm.`}>
                  Update requested{d.refreshRequest.requestedBy === "Claude" ? " by Claude" : ""}
                </button>
              )}
              <RowMenu label={`Actions for ${d.title}`} items={[
                { label: "Dismiss the update request", onSelect: () => void dismissRefresh(d), hidden: !canEdit || !d.refreshRequest },
                { label: openId === d.id ? "Close" : "Open", onSelect: () => setOpenId(openId === d.id ? null : d.id) },
                { label: "Open full page", href: docPageHref(d.id), hidden: !itemCode },
                { label: "Copy public link", onSelect: () => void navigator.clipboard?.writeText(d.shareUrl ?? "").catch(() => setError("Your browser did not allow copying.")), hidden: !d.shareUrl },
                { label: "Open public page", href: d.shareUrl ?? "", hidden: !d.shareUrl },
                { label: "Confluence sync…", onSelect: () => setSyncFor(d), hidden: !canEdit || !d.confluence?.linked },
                { label: "Check Confluence for changes…", onSelect: () => setRefreshFor(d), hidden: !canEdit || !(d.confluence?.linked && d.confluence.direction === "from_confluence") },
                { label: d.confluence?.linked ? "Update the Confluence page…" : d.publishRequest ? "Review the publish request…" : "Publish to Confluence…", onSelect: () => setConfluenceFor(d), hidden: !canEdit || !(canConfluence || d.confluence || d.publishRequest) || (d.confluence?.linked === true && d.confluence.direction === "from_confluence") },
                { label: "Remove", onSelect: () => void removeDoc(d), danger: true, hidden: !canEdit },
              ]} />
              </span>
              {openId === d.id && <div className="entry-expand"><DocEditor id={d.id} fullPageHref={itemCode ? docPageHref(d.id) : undefined} canEdit={canEdit} onChanged={load} onRemoved={() => { setOpenId(null); void load(); }} onError={setError} /></div>}
            </li>
            );
          })}
        </ul>
      </PanelSection>}
      <div hidden={!show("files")}>
        <PanelSection title="Files" summary="Images open in a preview">
        <FilesControl ref={filesRef} itemId={itemId} disabled={!canEdit} onError={setError} query={query} tracker={tracker} trackerShare={trackerShare} />
        </PanelSection>
      </div>
      <div hidden={!show("links")}>
        <PanelSection title="Links" summary="Each name is looked up for you">
        <LinksList ref={linksRef} ctx={ctx} itemId={itemId} disabled={!canEdit} onError={setError} query={query} tracker={tracker} trackerShare={trackerShare} {...(canConfluence ? { onImportPage: (pageUrl: string, kind: import("@pv/domain").DocKind | undefined) => setImporting({ pageUrl, ...(kind ? { kind } : {}) }) } : {})} />
        </PanelSection>
      </div>
    </div>
  );
}

/** `fullPageHref` shows "Open full page" (the reading page of the document); `page` is that reading page itself: wider, and it opens on the Preview. */
export function DocEditor({ id, canEdit, onChanged, onRemoved, onError, fullPageHref, page = false }: { id: string; canEdit: boolean; onChanged: () => Promise<void>; onRemoved: () => void; onError: (e: string | null) => void; fullPageHref?: string; page?: boolean }) {
  const [doc, setDoc] = useState<DocView | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState(page);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [viewing, setViewing] = useState<{ version: number; title: string; body: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const apply = useCallback((d: DocView) => { setDoc(d); setTitle(d.title); setBody(d.body ?? ""); }, []);
  useEffect(() => {
    let live = true;
    void fetch(`/api/documents/${id}?versions=1`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { document: DocView; versions: Version[] }) => { if (live) { apply(d.document); setVersions(d.versions); } })
      .catch(() => { if (live) onError("The document could not be opened."); });
    return () => { live = false; };
  }, [id, apply, onError]);

  const save = async (patch: Record<string, unknown>) => {
    if (!doc) return;
    onError(null);
    const r = await fetch(`/api/documents/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ baseVersion: doc.version, ...patch }) });
    const out = (await r.json().catch(() => ({}))) as { document?: DocView; current?: DocView; error?: string };
    if (r.ok && out.document) {
      apply(out.document);
      setNote(`Saved as version ${out.document.version}.`);
      const v = await fetch(`/api/documents/${id}?versions=1`).then((x) => x.json()).catch(() => null) as { versions?: Version[] } | null;
      if (v?.versions) setVersions(v.versions);
      await onChanged();
      return;
    }
    if (r.status === 409 && out.current) {
      apply(out.current); // show the newer text; the person's unsaved box is replaced, so say so
      setNote(null);
      onError(`${out.error} The newer text is shown; copy anything you still need from your edit.`);
      return;
    }
    onError(out.error ?? "The document could not be saved.");
  };

  const remove = async () => {
    if (!window.confirm(`Remove the document "${doc?.title}" and all its versions? This cannot be undone.`)) return;
    const r = await fetch(`/api/documents/${id}`, { method: "DELETE" });
    if (r.ok) onRemoved(); else onError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "The document could not be removed.");
  };

  const copy = async (formatted: boolean) => {
    if (formatted) {
      const r = await copyFormatted(body);
      setNote(r === "formatted" ? "Copied with its formatting. Paste it where you need it." : r === "text" ? "Your browser could not copy formatted text, so the Markdown was copied instead." : null);
      if (r === "failed") onError("Your browser did not allow copying.");
    } else if (await copyMarkdown(body)) setNote("Copied as Markdown."); else onError("Your browser did not allow copying.");
  };

  const showVersion = async (n: number) => {
    const r = await fetch(`/api/documents/${id}?version=${n}`);
    const out = (await r.json().catch(() => ({}))) as { version?: { version: number; title: string; body: string } };
    if (r.ok && out.version) setViewing(out.version);
  };

  if (!doc) return <p className="muted" role="status">Opening…</p>;
  const ro = !canEdit;
  return (
    <div className={page ? "docs-editor docs-editor-page" : "docs-editor"}>
      <div className="docs-meta">
        <label>Title <input value={title} disabled={ro} maxLength={200} onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (title.trim() && title !== doc.title) void save({ title }); }} /></label>
        <label>Kind{" "}
          <select value={doc.kind} disabled={ro} onChange={(e) => void save({ kind: e.target.value })}>
            {DOC_KINDS.map((k) => <option key={k} value={k}>{DOC_KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <label>Status{" "}
          <select value={doc.status} disabled={ro || doc.status === "approved"} onChange={(e) => void save({ status: e.target.value })}>
            <option value="draft">Draft</option>
            <option value="in_review">In review</option>
            {doc.status === "approved" && <option value="approved">Approved</option>}
          </select>
        </label>
      </div>
      <p className="muted">
        {doc.status === "approved" ? "Approved. Changing the text sends it back to review." : doc.kind === "prd" ? "Approval happens when the initiative moves from Design to Build, by a person with the Approver permission." : doc.kind === "discovery" ? "Approval happens when the initiative moves from Discover to Define, by a person with the Approver permission." : "No decision gate approves this kind of document, so it stays Draft or In review. The PRD and the Discovery document are the ones a gate approves."}
        {doc.aiDraft && <> This document was written by {aiLabel(doc.aiTool, doc.aiModel) ?? "an AI assistant"} and needs a person to accept it. {canEdit && <button type="button" className="btn" onClick={() => void save({ acceptDraft: true })}>Accept draft</button>}</>}
      </p>
      <div className="md-tabs" role="group" aria-label="Document view">
        <button type="button" className={preview ? "tool-btn" : "tool-btn tool-btn-on"} aria-pressed={!preview} onClick={() => setPreview(false)}>Write</button>
        <button type="button" className={preview ? "tool-btn tool-btn-on" : "tool-btn"} aria-pressed={preview} onClick={() => setPreview(true)}>Preview</button>
        <button type="button" className="tool-btn" onClick={() => void copy(true)} title="Copies the text with its headings and tables, to paste into an email, a document or Slack">Copy</button>
        <button type="button" className="tool-btn" onClick={() => void copy(false)}>Copy as Markdown</button>
        {fullPageHref && <a className="tool-btn" href={fullPageHref} target="_blank" rel="noopener">Open full page</a>}
        <span className="muted md-count">{body.length.toLocaleString("en-GB")} of {MAX_DOC_CHARS.toLocaleString("en-GB")} characters · Markdown</span>
      </div>
      {preview ? <MarkdownPreview text={body} /> : (
        <textarea aria-label={`Text of ${doc.title}`} className="docs-text" rows={page ? 32 : 18} value={body} readOnly={ro} spellCheck maxLength={MAX_DOC_CHARS}
          onChange={(e) => setBody(e.target.value)} onBlur={() => { if (body !== (doc.body ?? "")) void save({ body }); }} />
      )}
      {note && <p role="status" className="muted">{note}</p>}
      {versions && versions.length > 0 && (
        <details className="docs-versions">
          <summary>Versions ({versions.length})</summary>
          <ul>
            {versions.map((v) => (
              <li key={v.version}>
                Version {v.version} · {new Date(v.saved_at).toLocaleString()} · {aiLabel(v.ai_tool, v.ai_model) ?? v.saved_by_name ?? v.saved_via}{" "}
                <button type="button" className="btn" onClick={() => void showVersion(v.version)}>{`View version ${v.version}`}</button>
              </li>
            ))}
          </ul>
          {viewing && (
            <div className="docs-viewing">
              <h4>Version {viewing.version}: {viewing.title}</h4>
              <MarkdownPreview text={viewing.body} />
              {canEdit && <button type="button" className="btn" onClick={() => { void save({ title: viewing.title, body: viewing.body }); setViewing(null); }}>{`Restore version ${viewing.version}`}</button>}
              <button type="button" className="btn" onClick={() => setViewing(null)}>Close</button>
            </div>
          )}
        </details>
      )}
      {canEdit && <p><button type="button" className="btn btn-danger" onClick={() => void remove()}>Remove document</button></p>}
    </div>
  );
}
