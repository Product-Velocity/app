"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { DocKind } from "@pv/domain";
import type { ConfluenceView, PublishRequestView, ReadRequestView } from "@/lib/documents";
import { confluenceLine, confluenceStatus } from "./share-state";
import { ConfluenceImportDialog } from "./confluence-import-dialog";
import { ConfluencePanel, type PanelView } from "./confluence-panel";

/** Confluence for one company document (issue #804): the same panel, states and directions as a document on an initiative. */
export function CompanyDocConfluence({ doc, confluence, publishRequest, refreshRequest }: {
  doc: { id: string; title: string; version: number; aiDraft: boolean; characters: number };
  confluence: ConfluenceView | null;
  publishRequest: PublishRequestView | null;
  refreshRequest: ReadRequestView | null;
}) {
  const router = useRouter();
  const [panel, setPanel] = useState<{ start?: PanelView } | null>(null);
  const st = confluence ? confluenceStatus(confluence) : null;
  return (
    <div className="stack">
      <p>
        <button type="button" className="btn" onClick={() => setPanel({})}>Confluence…</button>{" "}
        {confluence && st && (
          <span className="hint">
            <strong>{st.chip}</strong> · {confluenceLine(confluence)} · <a href={confluence.pageUrl} target="_blank" rel="noopener noreferrer">Open “{confluence.pageTitle || "page"}” in Confluence ↗</a>
          </span>
        )}
      </p>
      {publishRequest && !confluence?.linked && (
        <p className="notice">
          <strong>Publish requested{publishRequest.requestedBy === "Claude" ? " by Claude" : ""}.</strong> Nothing is sent until a person confirms.{" "}
          <button type="button" className="btn" onClick={() => setPanel({ start: "setup" })}>Review the request…</button>
        </p>
      )}
      {refreshRequest && (
        <p className="notice">
          <strong>Update requested{refreshRequest.requestedBy === "Claude" ? " by Claude" : ""}.</strong> Nothing is read until you review what comes in.{" "}
          <button type="button" className="btn" onClick={() => setPanel({ start: "pull" })}>Review the update…</button>
        </p>
      )}
      {panel && <ConfluencePanel doc={{ ...doc, confluence }} itemId={null} {...(panel.start ? { start: panel.start } : {})} onClose={() => setPanel(null)} onChanged={() => router.refresh()} />}
    </div>
  );
}

/** Import a Confluence page as a company document, and the open requests to do so (issue #804). */
export function CompanyConfluenceImport({ tenantId, requests, show }: { tenantId: string; requests: ReadRequestView[]; /** the button sits in the toolbar of the grid, the open requests above it */ show: "button" | "requests" }) {
  const router = useRouter();
  const [importing, setImporting] = useState<{ pageUrl?: string; kind?: DocKind; after?: "once" | "sync"; twoWay?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dismiss = async (q: ReadRequestView) => {
    setError(null);
    const r = await fetch("/api/documents/import-confluence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "dismiss", tenant: tenantId, pageUrl: q.pageUrl }) }).catch(() => null);
    if (!r?.ok) { setError("The request could not be removed."); return; }
    router.refresh();
  };
  return (
    <>
      {show === "button" && <button type="button" className="btn" onClick={() => setImporting({})}>Import from Confluence…</button>}
      {requests.map((q) => (
        <p className="notice" key={q.pageUrl}>
          <strong>{q.requestedBy === "Claude" ? `Claude${q.aiModel ? ` (${q.aiModel})` : ""} asked for a Confluence page to be imported as a company document.` : "A request to import a Confluence page is open."}</strong>{q.note ? ` “${q.note}”` : ""} {q.pageUrl}{" "}
          <button type="button" className="btn" onClick={() => setImporting({ pageUrl: q.pageUrl ?? "", ...(q.docKind ? { kind: q.docKind as DocKind } : {}), after: q.mode, twoWay: q.direction === "both" })}>Review…</button>{" "}
          <button type="button" className="btn" onClick={() => void dismiss(q)}>Dismiss</button>
        </p>
      ))}
      {error && <p role="alert" className="error">{error}</p>}
      {importing && <ConfluenceImportDialog mode="import" itemId={null} tenantId={tenantId} prefill={importing} onClose={() => setImporting(null)} onChanged={() => router.refresh()} />}
    </>
  );
}
