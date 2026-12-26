"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ConfluenceView } from "@/lib/documents";
import { ConfluencePageTree, type TreePage } from "./confluence-page-tree";
import { ConfluenceSpacePicker, lastSpaceKey } from "./confluence-space-picker";
import { MergeChoices, unchosen } from "./confluence-merge-choices";
import { SYNC_DIRECTION_LABEL, type Choice, type MergeChunk } from "@pv/domain";

type Space = { key: string; name: string; type: string };
type Request = { mode: "once" | "sync"; spaceKey: string | null; parentUrl: string | null; title: string | null; note: string | null; requestedBy: "Claude" | "a person"; aiModel: string | null };
type Status = { suggestedTitle?: string; missingScopes?: string[]; request?: Request | null; canPublish: boolean; available: boolean; site: { name: string; url: string } | null; last: (ConfluenceView & { pageUrl: string }) | null; spaces?: Space[]; error?: string };
type Warning = { kind: string; what: string };
type Preview = {
  action: "create" | "update" | "none" | "conflict" | "gone"; why: string; mode: "once" | "sync"; title: string; spaceKey: string;
  parent: { id: string; title: string } | null; page: { id: string; url: string | null; version: number } | null; adopt?: boolean; warnings: Warning[]; notes: string[]; confirm: string;
};
type LinkPreview = { keep: "page" | "merge"; page: { id: string; version: number; title: string; url: string | null; spaceKey: string }; excerpt: string; truncated: boolean; chunks: MergeChunk[]; conflicts: number; lost: string[]; notes: string[]; warnings: Warning[]; confirm: string };
type How = "both" | "to_confluence" | "from_confluence" | "once";
type Keep = "pv" | "page" | "merge";
type Done = { action?: string; page: { url: string | null; version: number } | null; message: string };

const WARNING_WORD: Record<string, string> = { customer: "A customer", key_result: "A key result", value: "The business value", money: "An amount of money" };

/**
 * Setting up a document's page, and writing the document to it (issue #803: part of the one Confluence panel). Which page, how the two are kept together (both ways
 * by default), and, when an existing page is chosen, whose text is kept. Two steps: The preview says exactly what would happen (a new page, a new version of the page,
 * nothing, or a conflict because somebody saved the page in Confluence), warns about commercial text, and writes nothing. Only "Confirm" writes, and only
 * what was previewed. Page permissions stay in Confluence. Claude can prepare this; a person confirms (CLAUDE.md rule 3).
 */
export function ConfluenceDialog({ doc, onClose, onChanged, onUnlinked }: { doc: { id: string; title: string; version: number; aiDraft: boolean; characters?: number }; onClose: () => void; onChanged: () => void; onUnlinked?: () => void }) {
  const titleId = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [space, setSpace] = useState("");
  const [parentUrl, setParentUrl] = useState("");
  const [title, setTitle] = useState(doc.title);
  const [titleTouched, setTitleTouched] = useState(false);
  const [target, setTarget] = useState<"new" | "existing">("new");
  const [parent, setParent] = useState<TreePage | null>(null);
  const [existing, setExisting] = useState<TreePage | null>(null);
  const [how, setHow] = useState<How>("both");
  const [keepChoice, setKeep] = useState<Keep | null>(null);
  const [link, setLink] = useState<LinkPreview | null>(null);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void fetch(`/api/documents/${doc.id}/confluence?spaces=1`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((s: Status) => {
        if (!live) return;
        setStatus(s);
        // an open request (from a person or from Claude) fills the form; the person still reviews the preview and confirms
        const q = s.request;
        const known = (s.spaces ?? []).some((x) => x.key === q?.spaceKey);
        const last = lastSpaceKey();
        setSpace(q?.spaceKey && known ? q.spaceKey : ((s.spaces ?? []).some((x) => x.key === last) ? (last as string) : (s.spaces?.[0]?.key ?? "")));
        if (q?.parentUrl) setParentUrl(q.parentUrl);
        if (q?.title) { setTitle(q.title); setTitleTouched(true); } else if (s.suggestedTitle) setTitle(s.suggestedTitle);
        if (s.last?.linked) setHow(s.last.syncMode === "once" ? "once" : s.last.direction); else if (q?.mode === "once") setHow("once");
      })
      .catch(() => { if (live) setLoadError("Confluence could not be reached from here. Try again in a moment."); });
    return () => { live = false; };
  }, [doc.id]);
  useEffect(() => { firstRef.current?.focus(); }, [status]);

  const linked = status?.last?.linked ? status.last : null;
  const mode: "sync" | "once" = how === "once" ? "once" : "sync";
  const onExisting = !linked && target === "existing";
  // whose text is kept when an existing page is chosen: the page's when the document is still empty or only reads from the page, else the document's
  const keep: Keep = !onExisting ? "pv" : how === "from_confluence" ? "page" : keepChoice === "merge" && how !== "both" ? "pv" : (keepChoice ?? (doc.characters === 0 ? "page" : "pv"));
  const direction = how === "once" ? (keep === "page" ? "from_confluence" : "to_confluence") : how;
  const reset = () => { setPreview(null); setLink(null); setChoices({}); };
  const call = async (action: "preview" | "publish" | "unlink" | "dismiss" | "link-preview" | "link", extra: Record<string, unknown> = {}) => {
    setBusy(true); setError(null);
    try {
      const r = await fetch(`/api/documents/${doc.id}/confluence`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, mode, ...(mode === "sync" && direction !== "from_confluence" ? { direction } : {}), ...(linked ? {} : { spaceKey: space, ...(target === "existing" ? { existingPageId: existing?.id } : parent ? { parentPageId: parent.id } : { parentUrl: parentUrl.trim() || undefined }) }), ...(target === "existing" && !titleTouched ? {} : { title: title.trim() || undefined }), ...extra }),
      });
      const j = (await r.json().catch(() => ({}))) as { error?: string; preview?: Preview; link?: LinkPreview; done?: Done; ok?: boolean };
      if (!r.ok) { setError(j.error ?? "That did not work. Nothing was written."); return null; }
      return j;
    } catch {
      setError("Product Velocity could not be reached. Nothing was written.");
      return null;
    } finally { setBusy(false); }
  };
  const linkBody = () => ({ pageId: existing?.id, keep, direction });
  const doPreview = async () => {
    reset();
    if (keep === "pv") { const j = await call("preview"); if (j?.preview) setPreview(j.preview); return; }
    const j = await call("link-preview", linkBody());
    if (j?.link) setLink(j.link);
  };
  const doLink = async () => {
    if (!link) return;
    const j = await call("link", { ...linkBody(), confirm: link.confirm, choices });
    if (j?.done) { setDone(j.done); onChanged(); }
  };
  const doPublish = async (overwrite: boolean) => {
    if (!preview) return;
    const j = await call("publish", { confirm: preview.confirm, ...(overwrite ? { overwrite: true } : {}) });
    if (j?.done) { setDone(j.done); onChanged(); }
  };
  const doDismiss = async () => { const j = await call("dismiss"); if (j?.ok) { setStatus((s) => (s ? { ...s, request: null } : s)); onChanged(); } };
  const doUnlink = async () => { const j = await call("unlink"); if (j?.ok) { onChanged(); (onUnlinked ?? onClose)(); } };

  const adopting = Boolean(preview?.adopt);
  const noun = adopting ? "Replace the page" : preview?.action === "create" || preview?.action === "gone" ? "Create the page" : "Update the page";
  return (
    <div className="dialog-backdrop" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div className="dialog dialog-narrow" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{linked ? "Send to Confluence" : "Set up Confluence"}: {doc.title}</h2>
        {loadError && <p role="alert" className="error">{loadError}</p>}
        {!status && !loadError && <p role="status">Checking Confluence…</p>}
        {status && !status.available && (
          <p role="alert" className="notice">Confluence is not connected for this workspace. A workspace admin can connect it under Settings, Integrations, Confluence. Nothing can be published until then.</p>
        )}
        {status && status.available && !status.canPublish && <p role="alert" className="notice">Only a Creator or Admin can publish a document to Confluence.</p>}

        {status && status.available && status.canPublish && done && (
          <>
            <p role="status">{done.message}{done.page?.url && <> <a href={done.page.url} target="_blank" rel="noopener noreferrer">Open the page</a>{done.page.version > 1 ? ` (page version ${done.page.version})` : ""}.</>}</p>
            {mode === "once" && <p className="muted">The link has ended, as chosen: Product Velocity will not touch this page again.</p>}
            <div className="dialog-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Close</button></div>
          </>
        )}

        {status && status.available && status.canPublish && !done && (
          <>
            <p className="muted">Site: {status.site?.name}. Product Velocity writes the page only after you confirm a preview. <strong>Page permissions are not managed here</strong>: anyone who can see the space can read the page.</p>
            {(status.missingScopes?.length ?? 0) > 0 && <p role="alert" className="notice">The Confluence connection is missing permissions ({status.missingScopes!.join(", ")}). An admin can check and Reconnect under Settings, Integrations, Confluence.</p>}
            {status.error && <p role="alert" className="notice">{status.error}</p>}
            {status.request && (
              <div role="status" className="notice">
                <strong>{status.request.requestedBy === "Claude" ? `Claude${status.request.aiModel ? ` (${status.request.aiModel})` : ""} asked for this to be published.` : "A request to publish this is open."}</strong>
                {status.request.note ? ` “${status.request.note}”` : ""} The form is filled in from the request. Nothing is sent until you review the preview and confirm.
                <button type="button" className="btn" disabled={busy} onClick={() => void doDismiss()}>Dismiss the request</button>
              </div>
            )}
            {linked ? (
              <p>This document is on <a href={linked.pageUrl} target="_blank" rel="noopener noreferrer">{linked.pageTitle || "a Confluence page"}</a> in space {linked.spaceKey}. The page holds version {linked.publishedVersion}; the document is at version {doc.version}.{linked.outOfDate ? " The page is out of date." : ""}</p>
            ) : (
              <>
                <ConfluenceSpacePicker ref={firstRef} spaces={status.spaces ?? []} value={space} onChange={(k) => { setSpace(k); setParent(null); setExisting(null); reset(); }} />
                <fieldset className="dialog-row" style={{ border: 0, padding: 0 }}>
                  <legend className="dialog-label">Which page</legend>
                  <label><input type="radio" name={`${titleId}-w`} checked={target === "new"} onChange={() => { setTarget("new"); if (how === "from_confluence") setHow("both"); reset(); }} /> A new page</label>
                  <label><input type="radio" name={`${titleId}-w`} checked={target === "existing"} onChange={() => { setTarget("existing"); reset(); }} /> An existing page</label>
                </fieldset>
                {target === "new" && parentUrl && !parent && (
                  <p className="muted">Under the page from the request: {parentUrl} <button type="button" className="btn" onClick={() => { setParentUrl(""); reset(); }}>Use the tree instead</button></p>
                )}
                {space && !(target === "new" && parentUrl && !parent) && (
                  <ConfluencePageTree
                    key={space}
                    pagesUrl={`/api/documents/${doc.id}/confluence/pages`} spaceKey={space} spaceName={(status.spaces ?? []).find((x) => x.key === space)?.name}
                    label={target === "new" ? "Parent page or folder (optional)" : "Page to link"}
                    selectFolders={target === "new"}
                    topLabel={target === "new" ? "Top of the space (no parent page)" : undefined}
                    selectedId={target === "new" ? (parent?.id ?? null) : (existing?.id ?? null)}
                    onSelect={(pg) => { if (target === "new") setParent(pg); else setExisting(pg); reset(); }}
                  />
                )}
              </>
            )}
            {keep === "pv" && (
              <>
            <label className="dialog-label" htmlFor={`${titleId}-t`}>{!linked && target === "existing" ? "Page title (leave as it is to keep the page's own title)" : "Page title"}</label>
            <input id={`${titleId}-t`} type="text" maxLength={255} value={!linked && target === "existing" && !titleTouched ? (existing?.title ?? "") : title} placeholder={!linked && target === "existing" ? "The page's own title" : undefined} onChange={(e) => { setTitle(e.target.value); setTitleTouched(true); reset(); }} />
              </>
            )}
            <fieldset className="dialog-row" style={{ border: 0, padding: 0 }}>
              <legend className="dialog-label">How to keep them together</legend>
              <label><input type="radio" name={`${titleId}-m`} checked={how === "both"} onChange={() => { setHow("both"); reset(); }} /> {SYNC_DIRECTION_LABEL.both}: changes on either side are offered to the other</label>
              <label><input type="radio" name={`${titleId}-m`} checked={how === "to_confluence"} onChange={() => { setHow("to_confluence"); reset(); }} /> {SYNC_DIRECTION_LABEL.to_confluence}: the page is never read back</label>
              {onExisting && <label><input type="radio" name={`${titleId}-m`} checked={how === "from_confluence"} onChange={() => { setHow("from_confluence"); reset(); }} /> {SYNC_DIRECTION_LABEL.from_confluence}: the page is never written</label>}
              <label><input type="radio" name={`${titleId}-m`} checked={how === "once"} onChange={() => { setHow("once"); reset(); }} /> Copy once, then let go of the page</label>
              <p className="muted">You confirm every update.</p>
            </fieldset>
            {onExisting && (
              <fieldset className="dialog-row" style={{ border: 0, padding: 0 }}>
                <legend className="dialog-label">If both already have text</legend>
                <label><input type="radio" name={`${titleId}-k`} checked={keep === "pv"} disabled={how === "from_confluence"} onChange={() => { setKeep("pv"); reset(); }} /> Keep Product Velocity’s: the page’s content is replaced</label>
                <label><input type="radio" name={`${titleId}-k`} checked={keep === "page"} onChange={() => { setKeep("page"); reset(); }} /> Keep the page’s: the document takes its text</label>
                <label><input type="radio" name={`${titleId}-k`} checked={keep === "merge"} disabled={how !== "both"} onChange={() => { setKeep("merge"); reset(); }} /> Merge the two (both ways only)</label>
              </fieldset>
            )}

            {error && <p role="alert" className="error">{error}</p>}
            {preview && (
              <div className="stack" role="region" aria-label="Preview">
                <h3>Preview</h3>
                <p><strong>{preview.adopt ? "An existing page will be replaced" : preview.action === "create" ? "A new page will be created" : preview.action === "gone" ? "The old page is gone; a new page will be created" : preview.action === "update" ? "The page will be updated" : preview.action === "conflict" ? "The page was changed in Confluence" : "Nothing to publish"}</strong>{preview.action === "create" && !preview.adopt ? "." : `: ${preview.why}`}</p>
                <p className="muted">Title “{preview.title}”, space {preview.spaceKey}{preview.parent ? `, under “${preview.parent.title}”` : ""}.{preview.page?.url && <> <a href={preview.page.url} target="_blank" rel="noopener noreferrer">Current page</a>.</>}</p>
                {preview.warnings.length > 0 && (
                  <div role="alert" className="notice">
                    <strong>This text may be commercial.</strong> Confluence is your own site, but check who can read the page: {preview.warnings.map((w) => `${WARNING_WORD[w.kind] ?? "Something"} (${w.what})`).join("; ")}.
                  </div>
                )}
                {preview.notes.map((n) => <p key={n} className="muted">{n}</p>)}
              </div>
            )}

            {link && (
              <div className="stack" role="region" aria-label="Preview">
                <h3>Preview</h3>
                <p>Page “{link.page.title}” (version {link.page.version}), space {link.page.spaceKey}.{link.page.url && <> <a href={link.page.url} target="_blank" rel="noopener noreferrer">Open the page</a>.</>}</p>
                {link.keep === "page" && <pre className="import-excerpt" tabIndex={0} aria-label="The text the document would take (start)">{link.excerpt}{link.truncated ? "\n…" : ""}</pre>}
                {link.keep === "merge" && <MergeChoices name={titleId} chunks={link.chunks} choices={choices} onChoose={setChoices} />}
                {link.warnings.length > 0 && <div role="alert" className="notice"><strong>This text may be commercial.</strong> Check who can read the page: {link.warnings.map((w) => `${WARNING_WORD[w.kind] ?? "Something"} (${w.what})`).join("; ")}.</div>}
                {link.notes.map((n) => <p key={n} className="muted">{n}</p>)}
              </div>
            )}

            <div className="dialog-actions">
              {linked && <button type="button" className="btn btn-danger-quiet" disabled={busy} onClick={() => void doUnlink()}>Stop linking</button>}
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="button" className="btn" disabled={busy || (!linked && (!space || (target === "existing" && !existing)))} onClick={() => void doPreview()}>{busy && !preview && !link ? "Checking…" : "Preview"}</button>
              {link && <button type="button" className="btn btn-primary" disabled={busy || unchosen(link.chunks, choices) > 0} onClick={() => void doLink()}>{busy ? "Saving…" : link.keep === "page" ? "Confirm: take the page’s text" : "Confirm: save the merged text on both sides"}</button>}
              {preview && preview.action !== "none" && preview.action !== "conflict" && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void doPublish(false)}>{busy ? "Writing…" : `Confirm: ${noun}`}</button>}
              {preview && preview.action === "conflict" && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void doPublish(true)}>{busy ? "Writing…" : "Keep Product Velocity: replace the page"}</button>}
              {preview && preview.action === "none" && mode !== (linked?.syncMode ?? mode) && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void doPublish(false)}>Confirm</button>}
            </div>
          </>
        )}
        {status && status.available && !status.canPublish && <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>Close</button></div>}
        {status && !status.available && <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>Close</button></div>}
      </div>
    </div>
  );
}
