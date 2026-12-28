"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canEditItems } from "@pv/domain";
import { requireWorkspace } from "@/lib/session";
import { changeDocuments } from "../actions";
import type { DocumentChange } from "../rules";

export type DocState = { error?: string; saved?: string } | null;
const UUID = /^[0-9a-f-]{36}$/i;

const CHANGE: Record<string, DocumentChange> = { accept: "accept", draft: "draft", review: "in_review", approve: "approved" };

/** The buttons on a document's own page: the same change, with the same rules, as in the Documents grid. */
export async function updateWorkspaceDocument(_prev: DocState, form: FormData): Promise<DocState> {
  const change = CHANGE[String(form.get("action") ?? "")];
  if (!change) return { error: "Nothing to change." };
  const r = await changeDocuments([String(form.get("id") ?? "")], change);
  if (!r.ok) return { error: r.error };
  return r.changed.length ? { saved: "Saved." } : { error: "That document cannot be changed any more. Reload the page." };
}

export async function deleteWorkspaceDocument(form: FormData): Promise<void> {
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id) || form.get("confirm") !== "yes") redirect("/documents");
  const { supabase, active } = await requireWorkspace(`/documents/${id}`);
  if (canEditItems(active.role)) await supabase.from("workspace_documents").delete().eq("tenant_id", active.tenantId).eq("id", id);
  revalidatePath("/documents");
  redirect("/documents");
}
