import "server-only";
import { createHash } from "node:crypto";
import type { FileStore } from "@/lib/files/store";
import { makeLogoPng } from "./logo";
import { ACCENT_SLOTS, readTheme, type ThemeKind } from "./theme-parse";

/**
 * The PowerPoint and Word themes of the company brand (issue #750): reading a file for a proposal, and keeping one as the workspace's document theme. The file is data,
 * never instructions (rule 4): it is parsed for its colours and fonts only. Up to 10 MB, like any attachment; macro-enabled files are refused (see theme-parse.ts).
 */
export const MAX_THEME_UPLOAD = 10 * 1024 * 1024;

export type ThemeProposal = { source: "presentation"; sourceNote: string; name: string | null; colors: string[]; fonts: string[]; logoCandidates: string[]; logoDataUrl: string | null; notes: string[] };
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
export type SaveDeps = { rpc: Rpc; store: Pick<FileStore, "put" | "remove"> };

const MIME: Record<ThemeKind, string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** A proposal for the Brand card from a theme file: the accent colours and the dark colour, the two fonts, and the logo on the slide master. Saves nothing. */
export async function proposalFromFile(name: string, bytes: Uint8Array): Promise<{ ok: true; proposal: ThemeProposal } | { ok: false; error: string }> {
  if (bytes.length > MAX_THEME_UPLOAD) return { ok: false, error: "The file must be 10 MB or smaller." };
  const r = await readTheme(bytes, name);
  if (!r.ok) return r;
  const t = r.theme;
  const colors = [...new Set([...ACCENT_SLOTS.map((s) => t.colors[s]), t.colors.dk2].filter((c): c is string => !!c))];
  let logoDataUrl: string | null = null;
  if (t.logo) { const l = await makeLogoPng(t.logo); if (l.ok) logoDataUrl = `data:image/png;base64,${l.png.toString("base64")}`; }
  return { ok: true, proposal: { source: "presentation", sourceNote: name.slice(0, 300), name: t.name, colors, fonts: [t.fonts.major, t.fonts.minor].filter((f): f is string => !!f), logoCandidates: [], logoDataUrl, notes: colors.length === 0 ? ["The theme defines no colours."] : [] } };
}

export type SaveResult = { ok: true; kind: ThemeKind; fileName: string } | { ok: false; status: number; error: string };

/** Keeps the file as the workspace's theme for its kind: the bytes go to the private store under this workspace's folder, the row is written by the database function (which checks the person is an admin and the path), and the file it replaces is removed. */
export async function saveThemeFile(deps: SaveDeps, input: { tenantId: string; name: string; bytes: Uint8Array }): Promise<SaveResult> {
  if (input.bytes.length > MAX_THEME_UPLOAD) return { ok: false, status: 413, error: "The file must be 10 MB or smaller." };
  const r = await readTheme(input.bytes, input.name);
  if (!r.ok) return { ok: false, status: 400, error: r.error };
  const kind = r.theme.kind;
  const sha = createHash("sha256").update(input.bytes).digest("hex");
  const path = `brand/${input.tenantId}/files/${sha}.${kind}`;
  const theme = { name: r.theme.name, colors: r.theme.colors, fonts: r.theme.fonts };
  try { await deps.store.put(path, input.bytes, MIME[kind]); } catch (e) { if (!/exists|duplicate/i.test(String((e as Error).message))) return { ok: false, status: 500, error: "We could not store the file." }; }
  const { data, error } = await deps.rpc("workspace_brand_file_set", { p_tenant: input.tenantId, p_kind: kind, p_name: input.name.slice(0, 200), p_path: path, p_sha: sha, p_size: input.bytes.length, p_theme: theme });
  if (error) {
    return { ok: false, status: error.code === "42501" || error.code === "PV004" ? 403 : error.code === "PV031" ? 402 : 400, error: error.code === "42501" || error.code === "PV004" ? "Only a workspace admin can set a document theme." : error.code === "PV031" ? "Company branding is not part of this workspace's plan." : "We could not save the theme." };
  }
  const old = typeof data === "string" ? data : null;
  if (old && old !== path) await deps.store.remove(old).catch(() => undefined);
  return { ok: true, kind, fileName: input.name.slice(0, 200) };
}
