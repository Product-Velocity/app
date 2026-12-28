"use client";

import { DocumentsGrid, type ProfileLine } from "@/app/(workspace)/documents/documents-grid";
import type { DocumentRow } from "@/app/(workspace)/documents/rules";

/** The Documents grid with an in-memory stand-in for the server action; "Vision 5" is refused, so the way back can be tested. */
export function HarnessDocuments({ rows, profile, canEdit, isApprover }: { rows: DocumentRow[]; profile: ProfileLine; canEdit: boolean; isApprover: boolean }) {
  return (
    <DocumentsGrid
      rows={rows} profile={profile} rights={{ canEdit, isApprover, isAdmin: canEdit }}
      change={async (ids) => (ids.length === 1 && ids[0] === "d4" ? { ok: false, error: "We could not save the change." } : { ok: true, changed: ids })}
      tools={canEdit ? <button type="button" className="btn">Import from Confluence…</button> : undefined}
    />
  );
}
