"use server";

import { revalidatePath } from "next/cache";
import { canEditItems } from "@pv/domain";
import { requireWorkspace } from "@/lib/session";
import type { DocumentChange, DocumentOutcome } from "./rules";

const UUID = /^[0-9a-f-]{36}$/i;
const CHANGES: readonly DocumentChange[] = ["accept", "draft", "in_review", "approved"];

/**
 * Changes one or more workspace documents from the Documents grid (issue #836): a person accepts an AI draft as their own, or moves a document between
 * draft and in review; an Approver approves it or takes an approval back (docs/decisions/2026-12-28-approve-company-documents.md). The database refuses an
 * approval by anyone else and by an assistant (PV004); the check here gives a clear answer first.
 */
export async function changeDocuments(ids: string[], change: DocumentChange): Promise<DocumentOutcome> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, 200);
  if (wanted.length === 0 || !CHANGES.includes(change)) return { ok: false, error: "Nothing to change." };
  const { supabase, active } = await requireWorkspace("/documents");
  if (!canEditItems(active.role)) return { ok: false, error: "Your role in this workspace is read-only." };
  if (change === "approved" && !active.isApprover) return { ok: false, error: "Only an Approver can approve a document." };
  let q = supabase.from("workspace_documents").update(change === "accept" ? { ai_draft: false } : { status: change }).eq("tenant_id", active.tenantId).in("id", wanted);
  if (change === "approved" || (change !== "accept" && !active.isApprover)) q = q.neq("status", "approved");
  const { data, error } = await q.select("id");
  if (error) return { ok: false, error: error.code === "PV004" ? "Only an Approver can approve a document." : "We could not save the change." };
  revalidatePath("/documents");
  for (const id of wanted) revalidatePath(`/documents/${id}`);
  return { ok: true, changed: ((data ?? []) as { id: string }[]).map((d) => d.id) };
}
