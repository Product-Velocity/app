"use server";

import { revalidatePath } from "next/cache";
import { canEditItems } from "@pv/domain";
import { requireWorkspace } from "@/lib/session";
import type { DocumentChange, DocumentOutcome } from "./rules";

const UUID = /^[0-9a-f-]{36}$/i;
const CHANGES: readonly DocumentChange[] = ["accept", "draft", "in_review"];

/**
 * Changes one or more workspace documents from the Documents grid (issue #836): a person accepts an AI draft as their own, or moves a document between
 * draft and in review. Approval is not offered (docs/28-DECISION-GATES.md: a document is approved at a gate, nowhere else) and an approved one is left alone.
 */
export async function changeDocuments(ids: string[], change: DocumentChange): Promise<DocumentOutcome> {
  const wanted = [...new Set(ids)].filter((id) => UUID.test(id)).slice(0, 200);
  if (wanted.length === 0 || !CHANGES.includes(change)) return { ok: false, error: "Nothing to change." };
  const { supabase, active } = await requireWorkspace("/documents");
  if (!canEditItems(active.role)) return { ok: false, error: "Your role in this workspace is read-only." };
  let q = supabase.from("workspace_documents").update(change === "accept" ? { ai_draft: false } : { status: change }).eq("tenant_id", active.tenantId).in("id", wanted);
  if (change !== "accept") q = q.neq("status", "approved");
  const { data, error } = await q.select("id");
  if (error) return { ok: false, error: "We could not save the change." };
  revalidatePath("/documents");
  for (const id of wanted) revalidatePath(`/documents/${id}`);
  return { ok: true, changed: ((data ?? []) as { id: string }[]).map((d) => d.id) };
}
