import "server-only";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseFileStore } from "@/lib/files/store";

export type PublicThemeDeps = {
  brandByToken: (token: string) => Promise<{ tenant_id: string; status: string } | null>;
  fileRow: (tenantId: string, kind: string) => Promise<{ file_name: string; storage_path: string; sha256: string } | null>;
  read: (path: string) => Promise<Uint8Array | null>;
};
const MIME: Record<string, string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/**
 * A document theme file of a CONFIRMED company brand, for an AI co-worker that was told to start from it (issue #750). The address is a capability: the workspace's
 * random token, the kind and the file's own 256-bit hash, all three must match, so it cannot be guessed and stops working the moment the file is replaced or removed or the
 * brand goes back to draft. Anyone holding the address can read the file, like a shared file link, and only members of the workspace are given it (by get_brand).
 * Every failure answers the same "not found".
 */
export async function loadPublicTheme(token: string, kind: string, version: string, deps: PublicThemeDeps = defaultDeps()): Promise<{ bytes: Uint8Array; fileName: string; mime: string } | null> {
  if (!/^[0-9a-f]{32}$/.test(token) || (kind !== "pptx" && kind !== "docx") || !/^[0-9a-f]{64}$/.test(version)) return null;
  const brand = await deps.brandByToken(token);
  if (!brand || brand.status !== "confirmed") return null;
  const row = await deps.fileRow(brand.tenant_id, kind);
  if (!row) return null;
  const a = Buffer.from(row.sha256), b = Buffer.from(version);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const bytes = await deps.read(row.storage_path);
  return bytes ? { bytes, fileName: row.file_name, mime: MIME[kind]! } : null;
}

function defaultDeps(): PublicThemeDeps {
  const admin = () => createAdminClient({ via: "system" });
  return {
    brandByToken: async (token) => ((await admin().from("workspace_brand").select("tenant_id, status").eq("public_token", token).maybeSingle()).data as { tenant_id: string; status: string } | null) ?? null,
    fileRow: async (tenantId, kind) => ((await admin().from("workspace_brand_files").select("file_name, storage_path, sha256").eq("tenant_id", tenantId).eq("kind", kind).maybeSingle()).data as { file_name: string; storage_path: string; sha256: string } | null) ?? null,
    read: (path) => supabaseFileStore().get(path).catch(() => null),
  };
}
