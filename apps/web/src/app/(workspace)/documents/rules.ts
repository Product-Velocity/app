// What a person may do with a workspace document from the Documents grid (issue #836). The database has the last word (workspace_documents_guard).
// A company document never passes a gate, so an Approver approves it here (docs/decisions/2026-12-28-approve-company-documents.md). Initiative documents
// are approved at a gate, nowhere else.

export type DocumentStatus = "draft" | "in_review" | "approved";
export type DocumentChange = "accept" | DocumentStatus;
export type DocumentRights = { canEdit: boolean; isApprover: boolean };
export type DocumentOutcome = { ok: true; changed: string[] } | { ok: false; error: string };
export type DocumentRow = { id: string; title: string; kind: string; status: DocumentStatus; aiDraft: boolean; version: number; updated: string; confluence: string | null };

export const DOCUMENT_STATUS: Record<DocumentStatus, string> = { draft: "Draft", in_review: "In review", approved: "Approved" };

/** May this person make this change to this document? Only an Approver approves, and only an Approver takes an approval back. */
export function mayChange(d: Pick<DocumentRow, "status" | "aiDraft">, change: DocumentChange, who: DocumentRights): boolean {
  if (!who.canEdit) return false;
  if (change === "accept") return d.aiDraft;
  return change !== d.status && (who.isApprover || (change !== "approved" && d.status !== "approved"));
}

/** The document after the change. Approving an AI draft also accepts it, as in the database; sending it to review does not. */
export function afterChange<T extends Pick<DocumentRow, "status" | "aiDraft">>(d: T, change: DocumentChange): T {
  return change === "accept" ? { ...d, aiDraft: false } : { ...d, status: change, aiDraft: change !== "approved" && d.aiDraft };
}
