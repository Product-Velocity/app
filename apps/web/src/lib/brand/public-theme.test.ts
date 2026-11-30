import { describe, expect, it } from "vitest";
import { loadPublicTheme, type PublicThemeDeps } from "./public-theme";

const TOKEN = "a".repeat(32), SHA = "b".repeat(64);
const mk = (o: { brand?: { tenant_id: string; status: string } | null; row?: { file_name: string; storage_path: string; sha256: string } | null; bytes?: Uint8Array | null } = {}): PublicThemeDeps & { looked: string[] } => {
  const looked: string[] = [];
  return {
    looked,
    brandByToken: async (t) => { looked.push(t); return o.brand === undefined ? { tenant_id: "t1", status: "confirmed" } : o.brand; },
    fileRow: async () => (o.row === undefined ? { file_name: "Brand.pptx", storage_path: "brand/t1/files/x.pptx", sha256: SHA } : o.row),
    read: async () => (o.bytes === undefined ? Uint8Array.from([1, 2]) : o.bytes),
  };
};

describe("the document theme address", () => {
  it("serves the file of a confirmed brand when token, kind and hash all match", async () => {
    const r = await loadPublicTheme(TOKEN, "pptx", SHA, mk());
    expect(r && [r.fileName, r.mime, [...r.bytes]]).toEqual(["Brand.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation", [1, 2]]);
    expect((await loadPublicTheme(TOKEN, "docx", SHA, mk()))?.mime).toContain("wordprocessingml");
  });
  it("is the same 'not found' for a draft brand, a missing file, a wrong hash, a replaced file and a missing object", async () => {
    expect(await loadPublicTheme(TOKEN, "pptx", SHA, mk({ brand: { tenant_id: "t1", status: "draft" } }))).toBeNull();
    expect(await loadPublicTheme(TOKEN, "pptx", SHA, mk({ brand: null }))).toBeNull();
    expect(await loadPublicTheme(TOKEN, "pptx", SHA, mk({ row: null }))).toBeNull();
    expect(await loadPublicTheme(TOKEN, "pptx", "c".repeat(64), mk())).toBeNull();
    expect(await loadPublicTheme(TOKEN, "pptx", SHA, mk({ bytes: null }))).toBeNull();
  });
  it("does not even look anything up for a malformed token, kind or hash", async () => {
    const d = mk();
    for (const [t, k, v] of [["", "pptx", SHA], ["A".repeat(32), "pptx", SHA], [TOKEN, "xlsx", SHA], [TOKEN, "../pptx", SHA], [TOKEN, "pptx", "short"], [TOKEN, "pptx", "B".repeat(64)]] as const) expect(await loadPublicTheme(t, k, v, d), `${t}|${k}|${v}`).toBeNull();
    expect(d.looked).toEqual([]);
  });
});
