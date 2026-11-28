import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { MemoryFileStore } from "@/lib/files/store";
import { MAX_THEME_UPLOAD, proposalFromFile, saveThemeFile } from "./theme-files";

const THEME = `<a:theme name="Acme"><a:clrScheme name="Acme palette"><a:dk1><a:sysClr lastClr="000000"/></a:dk1><a:lt1><a:sysClr lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>
<a:accent1><a:srgbClr val="0B6E4F"/></a:accent1><a:accent2><a:srgbClr val="F59E0B"/></a:accent2><a:accent3><a:srgbClr val="2270ED"/></a:accent3><a:accent4><a:srgbClr val="D00000"/></a:accent4><a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6></a:clrScheme>
<a:fontScheme><a:majorFont><a:latin typeface="Fraunces"/></a:majorFont><a:minorFont><a:latin typeface="IBM Plex Sans"/></a:minorFont></a:fontScheme></a:theme>`;
const pptx = async (extra: Record<string, string> = {}) => { const z = new JSZip(); z.file("ppt/theme/theme1.xml", THEME); for (const [k, v] of Object.entries(extra)) z.file(k, v); return z.generateAsync({ type: "uint8array" }); };
const TENANT = "8fffef0f-d3df-4677-9cc5-5856efc5838f";

describe("theme proposals", () => {
  it("proposes the accent colours, the dark colour and the two fonts, and saves nothing", async () => {
    const r = await proposalFromFile("Brand.pptx", await pptx());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.proposal).toMatchObject({ source: "presentation", sourceNote: "Brand.pptx", name: "Acme palette", fonts: ["Fraunces", "IBM Plex Sans"] });
    expect(r.proposal.colors).toEqual(["#0b6e4f", "#f59e0b", "#2270ed", "#d00000", "#7c3aed", "#0891b2", "#1f2937"]);
  });
  it("refuses macro files and big files with a reason", async () => {
    expect((await proposalFromFile("x.pptm", await pptx())).ok).toBe(false);
    const big = await proposalFromFile("x.pptx", new Uint8Array(MAX_THEME_UPLOAD + 1));
    expect(!big.ok && big.error).toContain("10 MB");
  });
});

describe("keeping a theme file", () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const deps = (answer: { data?: unknown; error?: { code?: string; message: string } | null } = {}) => {
    const store = new MemoryFileStore();
    return { store, deps: { store, rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return { data: answer.data ?? null, error: answer.error ?? null }; } } };
  };

  it("stores the bytes under this workspace's folder, records them through the database function, and removes the file it replaced", async () => {
    const { store, deps: d } = deps({ data: `brand/${TENANT}/files/${"0".repeat(64)}.pptx` });
    await store.put(`brand/${TENANT}/files/${"0".repeat(64)}.pptx`, Uint8Array.from([1]));
    const bytes = await pptx();
    const r = await saveThemeFile(d, { tenantId: TENANT, name: "Brand.pptx", bytes });
    expect(r).toEqual({ ok: true, kind: "pptx", fileName: "Brand.pptx" });
    const call = calls.at(-1)!;
    expect(call.fn).toBe("workspace_brand_file_set");
    expect(call.args).toMatchObject({ p_tenant: TENANT, p_kind: "pptx", p_name: "Brand.pptx", p_size: bytes.length });
    expect(String(call.args.p_path)).toBe(`brand/${TENANT}/files/${call.args.p_sha}.pptx`);
    expect([...store.files.keys()]).toEqual([String(call.args.p_path)]); // the new file is there, the replaced one is gone
    expect(call.args.p_theme).toMatchObject({ colors: { accent1: "#0b6e4f" }, fonts: { major: "Fraunces" } });
  });
  it("answers a person who is not an admin with 403 and a plan without branding with 402, and removes nothing", async () => {
    const a = deps({ error: { code: "42501", message: "x" } });
    expect(await saveThemeFile(a.deps, { tenantId: TENANT, name: "Brand.pptx", bytes: await pptx() })).toMatchObject({ ok: false, status: 403 });
    const b = deps({ error: { code: "PV031", message: "x" } });
    expect(await saveThemeFile(b.deps, { tenantId: TENANT, name: "Brand.pptx", bytes: await pptx() })).toMatchObject({ ok: false, status: 402 });
  });
  it("refuses a file that is not a clean Office theme file before anything is stored", async () => {
    const { store, deps: d } = deps();
    const r = await saveThemeFile(d, { tenantId: TENANT, name: "Brand.pptx", bytes: Uint8Array.from([1, 2, 3]) });
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(store.files.size).toBe(0);
  });
});
