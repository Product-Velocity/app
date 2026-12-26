"use client";

import { useState } from "react";
import type { DocView } from "@/lib/documents";
import { ConfluenceDialog } from "./confluence-dialog";
import { ConfluenceImportDialog } from "./confluence-import-dialog";
import { ConfluenceMergeDialog } from "./confluence-merge-dialog";
import { ConfluenceSyncDialog } from "./confluence-sync-dialog";

export type PanelView = "state" | "setup" | "push" | "pull" | "merge";

/**
 * The one Confluence panel of a document (issue #803). A document that is not linked opens on the set-up (which page, how to keep them together, what to keep when
 * both have text). A linked one opens on its state with one next action; that action's preview opens in the same place and closing it comes back to the state.
 * `start` goes straight to one step (an open request asks for it).
 */
export function ConfluencePanel({ doc, itemId, start, onClose, onChanged }: { doc: Pick<DocView, "id" | "title" | "version" | "aiDraft" | "characters" | "confluence">; /** The initiative the document is on; null for a company document. */ itemId: string | null; start?: PanelView; onClose: () => void; onChanged: () => void }) {
  // decided once, when the panel opens: the document reloads after a write and the step on screen must not change under the person
  const [first] = useState<PanelView>(() => start ?? (doc.confluence?.linked ? "state" : "setup"));
  const [view, setView] = useState<PanelView>(first);
  const back = () => (first === "state" && view !== "state" ? setView("state") : onClose());
  const ref = { id: doc.id, title: doc.title };
  if (view === "state") return <ConfluenceSyncDialog doc={ref} onClose={onClose} onChanged={onChanged} onUpdatePage={() => setView("push")} onUpdateDocument={() => setView("pull")} onMerge={() => setView("merge")} />;
  if (view === "merge") return <ConfluenceMergeDialog doc={ref} onClose={back} onChanged={onChanged} />;
  if (view === "pull") return <ConfluenceImportDialog mode="refresh" itemId={itemId} doc={ref} onClose={back} onChanged={onChanged} />;
  return <ConfluenceDialog doc={{ ...ref, version: doc.version, aiDraft: doc.aiDraft, characters: doc.characters }} onClose={back} onUnlinked={onClose} onChanged={onChanged} />;
}
