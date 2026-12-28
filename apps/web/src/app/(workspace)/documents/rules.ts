// What a person may do with a workspace document from the Documents grid (issue #836). The database has the last word (workspace_documents_guard).
// There is no "approve" here: a document is approved at a decision gate, nowhere else (docs/28-DECISION-GATES.md).

export type DocumentStatus = "draft" | "in_review" | "approved";
export type DocumentChange = "accept" | "draft" | "in_review";
export type DocumentOutcome = { ok: true; changed: string[] } | { ok: false; error: string };
export type DocumentRow = { id: string; title: string; kind: string; status: DocumentStatus; aiDraft: boolean; version: number; updated: string; confluence: string | null };

export const DOCUMENT_STATUS: Record<DocumentStatus, string> = { draft: "Draft", in_review: "In review", approved: "Approved" };

/** Does this change apply to this document? An approved document keeps its status. */
export function mayChange(d: Pick<DocumentRow, "status" | "aiDraft">, change: DocumentChange): boolean {
  return change === "accept" ? d.aiDraft : d.status !== "approved" && d.status !== change;
}

/** The document after the change. Sending an AI draft to review does not accept it. */
export function afterChange<T extends Pick<DocumentRow, "status" | "aiDraft">>(d: T, change: DocumentChange): T {
  return change === "accept" ? { ...d, aiDraft: false } : { ...d, status: change };
}
