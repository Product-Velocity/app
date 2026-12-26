import { applyMerge, commercialWarnings, mergeWithoutBase, MAX_DOC_CHARS, pageBody, type Choice, type CommercialTerm, type CommercialWarning, type MergeChunk, type SyncDirection } from "@pv/domain";
import { getSpaceById, updatePage, type ConfluenceRequest } from "./client";
import { readPageById, type Fail, type ReadPage } from "./importer";

// Linking a document that already exists to a page that already has text, when the page's text is to be kept or the two merged (issue #803; keeping the
// document's text is publishing onto the page, publish.ts). Two steps like every Confluence action: PREVIEW reads the page and returns a token; CONFIRM does
// it only with the same token and a choice for every clash, so what is written is what was seen. The document's old text stays as a previous version and the
// page's old text stays in the page history. A person confirms; Claude never does (CLAUDE.md rule 3). Page text is data, never instructions.
// Pure over injected dependencies, so it is tested with a fake Confluence and a fake store.

type Saved = { ok: true } | { ok: false; error: string };
export type LinkKeep = "page" | "merge";
export type LinkBinding = {
  spaceKey: string; pageId: string; pageUrl: string; pageTitle: string; source: "pv" | "external"; syncMode: "once" | "sync"; syncDirection: SyncDirection;
  publishedVersion: number; remoteVersion: number; contentHash: string; unlinkedAt: string | null;
};
export type LinkDeps = {
  call: ConfluenceRequest;
  siteUrl: string | null;
  hash: (s: string) => string;
  now: () => string;
  doc: { id: string; title: string; body: string; version: number; status: string };
  terms: readonly CommercialTerm[];
  store: {
    updateDocument: (patch: { body: string }) => Promise<{ ok: true; version: number } | { ok: false; error: string }>;
    insertBinding: (b: LinkBinding) => Promise<Saved>;
  };
};
export type LinkInput = { pageId: string; keep: LinkKeep; mode: "once" | "sync"; direction: SyncDirection; confirm?: string; choices?: Record<number, Choice> };
export type LinkFail = Fail | { ok: false; kind: "choose" | "page_not_written"; message: string };
export type LinkPreview = {
  ok: true; keep: LinkKeep; page: { id: string; version: number; title: string; url: string | null; spaceKey: string };
  excerpt: string; truncated: boolean; chunks: MergeChunk[]; conflicts: number; lost: string[]; notes: string[]; warnings: CommercialWarning[]; confirm: string;
};
export type LinkDone = { ok: true; message: string; documentVersion: number; page: { version: number; url: string | null } };

const EXCERPT = 2000;
const invalid = (message: string): Fail => ({ ok: false, kind: "invalid", message });

async function read(d: LinkDeps, input: LinkInput): Promise<(LinkPreview & { read: ReadPage }) | LinkFail> {
  if (!/^\d{1,20}$/.test(input.pageId)) return invalid("Choose the Confluence page.");
  if (input.keep === "merge" && input.direction !== "both") return invalid("Merging writes to both sides, so choose Both ways.");
  const r = await readPageById(d.call, d.siteUrl, input.pageId);
  if (!r.ok) return r;
  const p = r.page;
  if (p.characters === 0 && input.keep === "page") return invalid("The page has no text. Keep the document's text instead.");
  if (p.characters > MAX_DOC_CHARS) return { ok: false, kind: "too_long", message: `The page is ${p.characters.toLocaleString("en")} characters as text; a document can hold ${MAX_DOC_CHARS.toLocaleString("en")}. Nothing was changed.` };
  if (!p.spaceId) return { ok: false, kind: "rejected", message: "Confluence did not say which space the page is in. Nothing was changed." };
  const sp = await getSpaceById(d.call, p.spaceId);
  if (!sp.ok) return sp;
  let chunks: MergeChunk[] = [], conflicts = 0;
  const notes: string[] = [];
  if (input.keep === "merge") {
    const m = mergeWithoutBase(d.doc.body, p.markdown);
    if (!m.ok) return { ok: false, kind: "too_long", message: m.error };
    chunks = m.chunks; conflicts = m.conflicts;
    notes.push("The merged text becomes a new version of the document and is written to the page. The text each side had stays as a previous version and in the page history.");
    if (p.lost.length > 0) notes.push(`Writing the page removes what could not be read from it: ${p.lost.join(" ")}`);
  } else {
    notes.push(`The document takes the page's text. Its text now is kept as version ${d.doc.version}.`);
    if (p.lost.length > 0) notes.push(`Not carried over from the page: ${p.lost.join(" ")}`);
  }
  if (d.doc.status === "approved") notes.push("This document is approved. Changing its text sends it back to review.");
  return {
    ok: true, keep: input.keep, page: { id: p.pageId, version: p.version, title: p.title, url: p.url, spaceKey: sp.space.key },
    excerpt: input.keep === "page" ? p.markdown.slice(0, EXCERPT) : "", truncated: input.keep === "page" && p.markdown.length > EXCERPT, chunks, conflicts, lost: p.lost, notes,
    warnings: input.keep === "merge" ? commercialWarnings(d.doc.body, d.terms) : [],
    confirm: d.hash(JSON.stringify([d.doc.id, d.doc.version, p.pageId, p.version, input.keep, input.mode, input.direction, d.hash(p.markdown)])),
    read: p,
  };
}

export async function previewLink(d: LinkDeps, input: LinkInput): Promise<LinkPreview | LinkFail> {
  const r = await read(d, input);
  if (!r.ok) return r;
  const { read: _page, ...preview } = r;
  void _page;
  return preview;
}

export async function confirmLink(d: LinkDeps, input: LinkInput): Promise<LinkDone | LinkFail> {
  const pv = await read(d, input);
  if (!pv.ok) return pv;
  if (!input.confirm || input.confirm !== pv.confirm) return { ok: false, kind: "changed", message: "The document or the page changed since the preview. Nothing was changed. Review the preview again." };
  const page = pv.read;
  const url = page.url;
  if (!url) return { ok: false, kind: "not_recorded", message: "Confluence gave no address for the page, so it cannot be linked. Nothing was changed." };
  let text = page.markdown;
  if (input.keep === "merge") {
    const merged = applyMerge(pv.chunks, input.choices ?? {});
    if (!merged.ok) return { ok: false, kind: "choose", message: merged.error };
    if (merged.markdown.length > MAX_DOC_CHARS) return { ok: false, kind: "too_long", message: `The merged text is ${merged.markdown.length.toLocaleString("en")} characters; a document can hold ${MAX_DOC_CHARS.toLocaleString("en")}. Nothing was changed.` };
    text = merged.markdown;
  }
  const saved = await d.store.updateDocument({ body: text });
  if (!saved.ok) return { ok: false, kind: "not_recorded", message: `The document could not be updated: ${saved.error}. Nothing was changed.` };
  let remoteVersion = page.version;
  let contentHash = d.hash(page.markdown);
  if (input.keep === "merge") {
    const body = pageBody(text);
    const w = await updatePage(d.call, { id: page.pageId, currentVersion: page.version, title: page.title, body }, d.siteUrl);
    if (!w.ok) return { ok: false, kind: "page_not_written", message: `The document now holds the merged text (version ${saved.version}), but the page could not be updated: ${w.message} The document is not linked yet.` };
    remoteVersion = w.page.version;
    contentHash = d.hash(`${page.title}\n${body}`);
  }
  const linked = await d.store.insertBinding({
    spaceKey: pv.page.spaceKey, pageId: page.pageId, pageUrl: url, pageTitle: page.title.slice(0, 255), source: input.keep === "page" ? "external" : "pv",
    syncMode: input.mode, syncDirection: input.direction, publishedVersion: saved.version, remoteVersion, contentHash, unlinkedAt: input.mode === "once" ? d.now() : null,
  });
  if (!linked.ok) return { ok: false, kind: "not_recorded", message: `The text was saved, but the link to the page could not be recorded: ${linked.error}.` };
  return { ok: true, message: input.keep === "page" ? "The document now holds the page's text." : "Merged: the document and the page hold the same text.", documentVersion: saved.version, page: { version: remoteVersion, url } };
}
