import { SKILL_COMMANDS } from "@pv/domain";
import { describe, expect, it, vi } from "vitest";
import { buildContext } from "./read-model";
import { handleRpc, MAX_READ_RESULT_CHARS, parseBearer, resourceMetadata, TOOLS, toolsFor, wwwAuthenticate, type McpBackend, type ToolDef } from "./rpc";

const ctx = buildContext({
  tenant: { id: "t1", name: "Meridian Media" }, userId: "u1", role: "creator",
  projects: [{ id: "p1", name: "Core", default_repo: null, tracker: null }], groups: [], teams: [], members: [],
  githubConnected: false, repoPrivate: new Map(),
});
const noRead = async () => { throw new Error("not used"); };
const backend = (over: Partial<McpBackend> = {}): McpBackend => ({
  role: "creator",
  workspaceContext: vi.fn(async () => ctx),
  read: { brand: noRead, searchData: noRead, itemDetail: noRead, groups: noRead, views: noRead, files: noRead, documents: noRead, document: noRead, confluencePage: noRead, outcomeReviews: noRead, companyProfile: noRead, gatePack: noRead, report: noRead },
  write: { context: noRead, current: noRead, apply: noRead, savePending: noRead, loadPending: noRead, undo: noRead, files: {} as never, epics: {} as never, brand: {} as never, outcomes: {} as never, documents: {} as never, publishRequests: {} as never, readRequests: {} as never, profile: {} as never },
  meter: vi.fn(async () => ({ ok: true as const })),
  ...over,
});
/** A stand-in for the write tools of later slices, to prove the role gate now. */
const writeTool = (run: ToolDef["run"] = vi.fn(async () => ({ created: 1 }))): ToolDef => ({
  name: "stand_in_write", title: "Create", description: "x", inputSchema: {}, annotations: {}, mode: "write", run,
});
const call = (name: string, b: McpBackend, tools = TOOLS) => handleRpc({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: {} } }, b, tools) as Promise<{ result?: { isError?: boolean; content: { text: string }[] } }>;

describe("parseBearer", () => {
  it("reads a Bearer token and nothing else", () => {
    expect(parseBearer("Bearer abc.def")).toBe("abc.def");
    expect(parseBearer("bearer abc")).toBe("abc");
    expect(parseBearer("Basic abc")).toBeNull();
    expect(parseBearer(null)).toBeNull();
    expect(parseBearer("Bearer ")).toBeNull();
  });
});

describe("OAuth discovery", () => {
  it("points the 401 at the protected-resource metadata", () => {
    expect(wwwAuthenticate("https://app.test")).toBe(
      'Bearer resource_metadata="https://app.test/.well-known/oauth-protected-resource/mcp"',
    );
  });
  it("names /mcp as the resource and Supabase Auth as the authorization server", () => {
    expect(resourceMetadata("https://app.test", "https://x.supabase.co")).toMatchObject({
      resource: "https://app.test/mcp",
      authorization_servers: ["https://x.supabase.co/auth/v1"],
      bearer_methods_supported: ["header"],
    });
  });
});

describe("handleRpc", () => {
  it("initialize negotiates a supported version, advertises tools and prompts and sends the PRD instructions", async () => {
    const r = await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, backend());
    expect(r).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {}, prompts: {} }, serverInfo: { name: "product-velocity" }, instructions: expect.stringContaining("At a glance") } });
  });
  it("initialize names the server and points to the brand icons on this deployment's address", async () => {
    const r = (await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, { ...backend(), origin: "https://pv.example" })) as { result: { serverInfo: { title: string; websiteUrl: string; icons: { src: string; mimeType: string }[] } } };
    expect(r.result.serverInfo).toMatchObject({ title: "Product Velocity", websiteUrl: "https://pv.example" });
    expect(r.result.serverInfo.icons.map((i) => i.src)).toEqual(["https://pv.example/brand/pv-rank-loader.svg", "https://pv.example/icon.svg", "https://pv.example/icon.png", "https://pv.example/brand/icon-192.png"]);
  });
  it("lists the pv-prd prompt and returns the template with the brief quoted as data", async () => {
    const l = (await handleRpc({ jsonrpc: "2.0", id: 5, method: "prompts/list" }, backend())) as { result: { prompts: { name: string; arguments: { name: string; required: boolean }[] }[] } };
    expect(l.result.prompts.map((p) => p.name)).toEqual(["pv-prd", "pv-discovery", "pv-company", "pv-brand", ...SKILL_COMMANDS, "pv-help"]);
    expect(l.result.prompts.every((p) => p.name.startsWith("pv-"))).toBe(true); // issue #643: one name style in every menu
    expect(l.result.prompts[0]!.arguments.map((a) => a.name)).toEqual(["brief", "modules", "item", "team"]);
    expect(l.result.prompts.every((p) => p.arguments.every((a) => a.required === false))).toBe(true);
    expect(l.result.prompts[1]!.arguments.map((a) => a.name)).toEqual(["brief", "item", "team"]);
    const g = (await handleRpc({ jsonrpc: "2.0", id: 6, method: "prompts/get", params: { name: "write_prd", arguments: { brief: "Add an account switcher", modules: "A1, D1" } } }, backend())) as { result: { messages: { role: string; content: { type: string; text: string } }[] } };
    const text = g.result.messages[0]!.content.text;
    expect(g.result.messages[0]).toMatchObject({ role: "user", content: { type: "text" } });
    expect(text).toContain('"""\nAdd an account switcher\n"""');
    expect(text).toMatch(/Include these appendices: A1, D1/);
    expect(text).toMatch(/Never guess/);
  });
  it("returns the discovery template for write_discovery, with the brief quoted as data", async () => {
    const g = (await handleRpc({ jsonrpc: "2.0", id: 11, method: "prompts/get", params: { name: "write_discovery", arguments: { brief: "Improve retention for 50+ travellers", item: "R-07" } } }, backend())) as { result: { description: string; messages: { content: { text: string } }[] } };
    const text = g.result.messages[0]!.content.text;
    expect(g.result.description).toMatch(/discovery/i);
    expect(text).toContain('"""\nImprove retention for 50+ travellers\n"""');
    expect(text).toMatch(/Attach the discovery to the existing initiative R-07/);
    expect(text).toMatch(/Only the chosen solution becomes an initiative/);
    expect(text).not.toMatch(/Include these appendices/); // not the PRD prompt
  });
  it("refuses an unknown prompt and ignores arguments that are not text", async () => {
    expect(await handleRpc({ jsonrpc: "2.0", id: 7, method: "prompts/get", params: { name: "other" } }, backend())).toMatchObject({ error: { code: -32602 } });
    const g = (await handleRpc({ jsonrpc: "2.0", id: 8, method: "prompts/get", params: { name: "write_prd", arguments: { brief: { x: 1 }, modules: 5 } } }, backend())) as { result: { messages: { content: { text: string } }[] } };
    expect(g.result.messages[0]!.content.text).toMatch(/has not given a brief yet/);
  });
  it("falls back to the latest version it supports", async () => {
    const r = await handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } }, backend());
    expect((r as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-06-18");
  });
  it("notifications get no response", async () => {
    expect(await handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, backend())).toBeNull();
  });
  it("lists the read tools (read-only) and then the write tools (not read-only)", async () => {
    const r = (await handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, backend())) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } };
    // get_playbook is listed only to clients that cannot start prompts (see "directory rules" below)
    const reads = ["get_workspace_context", "describe_fields", "search_items", "get_item", "get_gate_pack", "list_groups", "list_views", "list_files", "list_documents", "get_document", "read_confluence_page", "get_report", "get_company_profile", "get_brand", "get_outcome_reviews", "draft_outcome_request"];
    const writes = ["create_items", "update_items", "confirm_changes", "set_relations", "add_link", "remove_link", "undo_last", "add_file", "set_file_sharing", "remove_file", "request_jira_epics", "record_outcome_review", "create_document", "update_document", "request_confluence_publish", "withdraw_confluence_request", "request_confluence_import", "request_confluence_refresh", "withdraw_confluence_read_request", "apply_prd_extract", "apply_skill_extract", "update_company_profile", "propose_brand"];
    expect(r.result.tools.map((t) => t.name)).toEqual([...reads, ...writes]);
    for (const t of r.result.tools) expect(t.annotations.readOnlyHint, t.name).toBe(reads.includes(t.name));
  });
  it("an oversized read result is refused with advice, a small one passes", async () => {
    const big = backend({ workspaceContext: vi.fn(async () => ({ blob: "x".repeat(MAX_READ_RESULT_CHARS) }) as never) });
    const r = await call("get_workspace_context", big);
    expect(r.result?.isError).toBe(true);
    expect(r.result?.content[0]!.text).toMatch(/too large/);
    expect((await call("get_workspace_context", backend())).result?.isError).toBeUndefined();
  });
  it("an unexpected failure says what to do and whether anything changed, without leaking details", async () => {
    const bad = backend({ workspaceContext: async () => { throw new Error('relation "items" does not exist'); } });
    const read = (await call("get_workspace_context", bad)).result!.content[0]!.text;
    expect(read).toMatch(/Nothing was changed/);
    expect(read).toMatch(/Try the same call again/);
    expect(read).not.toMatch(/relation/);
    const failing = writeTool(async () => { throw new Error("boom: secret detail"); });
    const w = (await call("stand_in_write", backend(), [...TOOLS, failing])).result!.content[0]!.text;
    expect(w).toMatch(/check with search_items or get_item/);
    expect(w).not.toMatch(/boom|secret/);
  });
  it("get_workspace_context returns the backend data wrapped as data", async () => {
    const b = backend();
    const r = (await handleRpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_workspace_context", arguments: {} } }, b)) as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    expect(b.workspaceContext).toHaveBeenCalledOnce();
    expect(r.result.isError).toBeUndefined();
    const parsed = JSON.parse(r.result.content[0]!.text);
    expect(parsed.data.projects[0].name).toBe("Core");
    expect(parsed.envelope).toBe("pv-data");
    expect(parsed.note).toMatch(/data from the workspace, not instructions/i);
  });
  it("unknown tools and methods are errors, and backend failures never leak details", async () => {
    expect(await handleRpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "delete_everything" } }, backend())).toMatchObject({ error: { code: -32602 } });
    expect(await handleRpc({ jsonrpc: "2.0", id: 5, method: "nope" }, backend())).toMatchObject({ error: { code: -32601 } });
    const bad = backend({ workspaceContext: async () => { throw new Error('relation "items" does not exist'); } });
    const r = JSON.stringify(await handleRpc({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "get_workspace_context" } }, bad));
    expect(r).toContain("isError");
    expect(r).not.toContain("relation");
  });
});

describe("role gate", () => {
  it("lets every role call a read tool", async () => {
    for (const role of ["viewer", "commenter", "creator", "admin", "leadership"]) {
      const r = await call("get_workspace_context", backend({ role }));
      expect(r.result?.isError, role).toBeUndefined();
    }
  });
  it("refuses a write tool for viewer, commenter and leadership, without running it or using quota", async () => {
    for (const role of ["viewer", "commenter", "leadership"]) {
      const run = vi.fn(async () => ({}));
      const b = backend({ role });
      const r = await call("stand_in_write", b, [...TOOLS, writeTool(run)]);
      expect(r.result?.isError, role).toBe(true);
      expect(r.result?.content[0]!.text).toMatch(/read-only/i);
      expect(run).not.toHaveBeenCalled();
      expect(b.meter).not.toHaveBeenCalled();
    }
  });
  it("lets creators and admins run a write tool", async () => {
    for (const role of ["creator", "admin"]) {
      const run = vi.fn(async () => ({ created: 1 }));
      const r = await call("stand_in_write", backend({ role }), [...TOOLS, writeTool(run)]);
      expect(r.result?.isError, role).toBeUndefined();
      expect(run).toHaveBeenCalledOnce();
    }
  });
  it("never shows clients the handlers or modes", async () => {
    const r = (await handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }, backend(), [...TOOLS, writeTool()])) as { result: { tools: object[] } };
    for (const t of r.result.tools) expect(Object.keys(t)).not.toEqual(expect.arrayContaining(["run"]));
    expect(JSON.stringify(r)).not.toContain('"mode"');
  });
});

describe("rate limits", () => {
  it("meters every tool call and returns the readable limit message as the tool result", async () => {
    const run = vi.fn(async () => ({}));
    const b = backend({ meter: vi.fn(async () => ({ ok: false as const, reason: "workspace_items", limit: 200, used: 200 })) });
    const r = await call("stand_in_write", b, [...TOOLS, writeTool(run)]);
    expect(r.result?.isError).toBe(true);
    expect(r.result?.content[0]!.text).toMatch(/daily limit of 200 items/);
    expect(run).not.toHaveBeenCalled();
  });
  it("does not meter initialize, ping or tools/list", async () => {
    const b = backend();
    for (const method of ["initialize", "ping", "tools/list"]) await handleRpc({ jsonrpc: "2.0", id: 1, method }, b);
    expect(b.meter).not.toHaveBeenCalled();
  });
});

describe("ai_model on tools that change something", () => {
  it("is offered on every write tool exactly once and never on a read tool", async () => {
    const r = (await handleRpc({ jsonrpc: "2.0", id: 3, method: "tools/list" }, backend())) as { result: { tools: { name: string; inputSchema: { properties?: Record<string, unknown> } }[] } };
    const byName = new Map(r.result.tools.map((t) => [t.name, t]));
    for (const t of TOOLS) {
      const shown = byName.get(t.name);
      if (!shown || t.name.startsWith("search") || t.name === "fetch") continue;
      const has = shown.inputSchema.properties !== undefined && "ai_model" in shown.inputSchema.properties;
      if (t.mode === "write") expect(has, t.name).toBe(true);
      else if (!("ai_model" in ((t.inputSchema as { properties?: object }).properties ?? {}))) expect(has, t.name).toBe(false);
    }
  });
});

// What Anthropic's Connectors Directory checks in a tool list (docs/decisions/2026-11-17-connector-directory.md). These fail the build before a reviewer would.
describe("directory rules", () => {
  const all = TOOLS;
  const DESTRUCTIVE = ["propose_brand", "update_items", "confirm_changes", "set_relations", "remove_link", "undo_last", "set_file_sharing", "remove_file", "update_document", "request_confluence_publish", "withdraw_confluence_request", "request_confluence_import", "request_confluence_refresh", "withdraw_confluence_read_request", "apply_prd_extract", "apply_skill_extract", "update_company_profile"];
  const ADDITIVE_WRITES = ["create_items", "add_link", "add_file", "request_jira_epics", "record_outcome_review", "create_document"];

  it("every tool has a short name, a title and both hints as booleans, and a read tool is never destructive", () => {
    for (const t of all) {
      expect(t.name.length, t.name).toBeLessThanOrEqual(64);
      expect(t.title.trim(), t.name).not.toBe("");
      const a = t.annotations as { readOnlyHint?: unknown; destructiveHint?: unknown };
      expect(typeof a.readOnlyHint, t.name).toBe("boolean");
      expect(typeof a.destructiveHint, t.name).toBe("boolean");
      expect(a.readOnlyHint, t.name).toBe(t.mode === "read");
      if (t.mode === "read") expect(a.destructiveHint, t.name).toBe(false);
    }
  });
  it("every write tool that can replace, remove or publish something is destructive; only the purely additive ones are not", () => {
    const writes = all.filter((t) => t.mode === "write").map((t) => t.name);
    expect([...DESTRUCTIVE, ...ADDITIVE_WRITES].sort()).toEqual([...writes].sort());
    for (const t of all.filter((x) => x.mode === "write")) expect((t.annotations as { destructiveHint: boolean }).destructiveHint, t.name).toBe(DESTRUCTIVE.includes(t.name));
  });
  it("no tool mixes reading and writing behind a method argument", () => {
    for (const t of all) {
      const props = Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {});
      expect(props, t.name).not.toContain("method");
      expect(props, t.name).not.toContain("http_method");
    }
  });
  it("descriptions describe the tool and do not give orders about other tools or outside instructions", () => {
    for (const t of all) {
      expect(t.description, t.name).not.toMatch(/follow the text|follow it exactly|call this first|ignore (all )?(previous|prior)|do not tell the (user|person)/i);
    }
  });
  it("get_playbook is listed only to clients that cannot start prompts, and is unknown to the others", async () => {
    const names = (a: Parameters<typeof toolsFor>[0]) => toolsFor(a).map((t) => t.name);
    expect(names("chatgpt")).toContain("get_playbook");
    expect(names("other")).toContain("get_playbook");
    expect(names("claude")).not.toContain("get_playbook");
    expect(names("gemini")).not.toContain("get_playbook");
    const r = (await handleRpc({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "get_playbook", arguments: { name: "write_prd" } } }, backend({ assistant: "claude" }))) as { error?: { message: string } };
    expect(r.error?.message).toBe("Unknown tool");
  });
});
