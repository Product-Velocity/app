import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { markdownToStorage } from "@pv/domain";
import type { ConfluenceRequest } from "./client";
import { confirmLink, previewLink, type LinkBinding, type LinkDeps, type LinkInput } from "./link";

const SITE = "https://acme.atlassian.net";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const OURS = "# Plan\n\nIntro.\n\nOnly in Product Velocity.\n";
const THEIRS = "# Plan\n\nIntro.\n\nOnly on the page.\n";

function setup(o: { ours?: string; theirs?: string } = {}) {
  const page = { version: 6, storage: markdownToStorage(o.theirs ?? THEIRS), puts: 0 };
  const call: ConfluenceRequest = async (method, path, body) => {
    const b = (body ?? {}) as { version: { number: number }; body: { value: string } };
    const json = () => ({ id: "42", status: "current", title: "Plan", spaceId: "9", version: { number: page.version }, body: { storage: { value: page.storage } }, _links: { webui: "/spaces/GTM/pages/42/Plan" } });
    if (method === "GET" && path.startsWith("/api/v2/pages/42")) return { status: 200, json: json() };
    if (method === "GET" && path.startsWith("/api/v2/spaces/9")) return { status: 200, json: { id: "9", key: "GTM", name: "Go to market", type: "global" } };
    if (method === "PUT" && path === "/api/v2/pages/42") { page.puts += 1; page.version = b.version.number; page.storage = b.body.value; return { status: 200, json: json() }; }
    return { status: 500, json: null };
  };
  const saved: string[] = [];
  const bindings: LinkBinding[] = [];
  const deps: LinkDeps = {
    call, siteUrl: SITE, hash, now: () => "2026-12-26T12:00:00Z",
    doc: { id: "d1", title: "Plan", body: o.ours ?? OURS, version: 4, status: "draft" }, terms: [],
    store: {
      updateDocument: async (p) => { saved.push(p.body); return { ok: true, version: 5 }; },
      insertBinding: async (b) => { bindings.push(b); return { ok: true }; },
    },
  };
  return { deps, page, saved, bindings };
}
const input = (over: Partial<LinkInput> = {}): LinkInput => ({ pageId: "42", keep: "page", mode: "sync", direction: "both", ...over });

describe("linking a document to an existing page", () => {
  it("keeping the page's text previews first and writes nothing, then updates the document only", async () => {
    const s = setup();
    const p = await previewLink(s.deps, input());
    expect(p.ok && p.excerpt).toContain("Only on the page.");
    expect(s.saved).toEqual([]);
    const done = await confirmLink(s.deps, input({ confirm: p.ok ? p.confirm : "" }));
    expect(done.ok).toBe(true);
    expect(s.saved[0]).toContain("Only on the page.");
    expect(s.page.puts).toBe(0);
    expect(s.bindings[0]).toMatchObject({ source: "external", syncDirection: "both", publishedVersion: 5, remoteVersion: 6, unlinkedAt: null });
  });
  it("a merge needs a choice where the texts differ and leaves both sides the same", async () => {
    const s = setup();
    const p = await previewLink(s.deps, input({ keep: "merge" }));
    if (!p.ok) throw new Error(p.message);
    expect(p.conflicts).toBe(1);
    const unchosen = await confirmLink(s.deps, input({ keep: "merge", confirm: p.confirm }));
    expect(unchosen).toMatchObject({ ok: false, kind: "choose" });
    expect(s.saved).toEqual([]);
    const i = p.chunks.findIndex((c) => c.kind === "conflict");
    const done = await confirmLink(s.deps, input({ keep: "merge", confirm: p.confirm, choices: { [i]: "both" } }));
    expect(done.ok).toBe(true);
    expect(s.saved[0]).toContain("Only in Product Velocity.");
    expect(s.saved[0]).toContain("Only on the page.");
    expect(s.page.puts).toBe(1);
    expect(s.page.storage).toContain("Only in Product Velocity.");
  });
  it("refuses a merge that may not write the page, a stale token and copy-once leaves no live link", async () => {
    const s = setup();
    expect(await previewLink(s.deps, input({ keep: "merge", direction: "from_confluence" }))).toMatchObject({ ok: false, kind: "invalid" });
    expect(await confirmLink(s.deps, input({ confirm: "stale" }))).toMatchObject({ ok: false, kind: "changed" });
    expect(s.saved).toEqual([]);
    const p = await previewLink(s.deps, input({ mode: "once" }));
    await confirmLink(s.deps, input({ mode: "once", confirm: p.ok ? p.confirm : "" }));
    expect(s.bindings[0]!.unlinkedAt).not.toBeNull();
  });
});
