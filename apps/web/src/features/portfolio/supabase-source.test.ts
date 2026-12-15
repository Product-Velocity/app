import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { friendlyError, PAGE_SIZE, SupabaseDataSource } from "./supabase-source";

type Call = { table?: string; rpc?: string; ops: [string, unknown[]][] };

/** A stand-in for the Supabase client that records the query chain and answers from a queue. */
function fake(responses: { data?: unknown; error?: unknown }[]) {
  const calls: Call[] = [];
  const make = (call: Call) => {
    const proxy: unknown = new Proxy({}, {
      get(_t, prop) {
        if (prop === "then") {
          const res = responses.shift() ?? { data: [] };
          return (resolve: (v: unknown) => void) => resolve({ data: res.data ?? null, error: res.error ?? null });
        }
        return (...args: unknown[]) => { call.ops.push([String(prop), args]); return proxy; };
      },
    });
    return proxy;
  };
  const client = {
    from: (table: string) => { const c: Call = { table, ops: [] }; calls.push(c); return make(c); },
    rpc: (name: string, args: unknown) => { const c: Call = { rpc: name, ops: [["args", [args]]] }; calls.push(c); return make(c); },
  } as unknown as SupabaseClient;
  return { client, calls };
}
/**
 * Like fake(), but answers by table or database function name, because loadItems asks for all its tables at once and the order
 * of those requests is not part of the contract. A list is the pages of one table, in order; the last one repeats.
 */
function fakeBy(byName: Record<string, { data?: unknown; error?: unknown } | { data?: unknown; error?: unknown }[]>) {
  const queues = new Map(Object.entries(byName).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  const calls: Call[] = [];
  const make = (name: string, call: Call) => {
    const proxy: unknown = new Proxy({}, {
      get(_t, prop) {
        if (prop === "then") {
          const q = queues.get(name);
          const res = (q && q.length > 1 ? q.shift() : q?.[0]) ?? { data: [] };
          return (resolve: (v: unknown) => void) => resolve({ data: res.data ?? null, error: res.error ?? null });
        }
        return (...args: unknown[]) => { call.ops.push([String(prop), args]); return proxy; };
      },
    });
    return proxy;
  };
  const client = {
    from: (table: string) => { const c: Call = { table, ops: [] }; calls.push(c); return make(table, c); },
    rpc: (name: string, args: unknown) => { const c: Call = { rpc: name, ops: [["args", [args]]] }; calls.push(c); return make(name, c); },
  } as unknown as SupabaseClient;
  return { client, calls };
}
const has = (c: Call, op: string, ...args: unknown[]) => c.ops.some(([o, a]) => o === op && JSON.stringify(a) === JSON.stringify(args));

const row = (i: number) => ({ id: `i${i}`, tenant_id: "t1", cycle_id: null, item_code: `R-${i}`, initiative_name: "t", stack_rank: i, home_project_id: "p", owner_user_id: null, moscow: null, effort: null, health: null, value_12m: "1200.50", confidence: "High", start_date: null, end_date: null, status: null, delivery_progress_pct: "40.00", kr_target: "7" });

describe("loadItems", () => {
  it("reads every page, filtered by tenant and cycle, in rank order", async () => {
    const page1 = Array.from({ length: PAGE_SIZE }, (_, i) => row(i + 1));
    const page2 = Array.from({ length: 300 }, (_, i) => row(PAGE_SIZE + i + 1));
    const { client, calls } = fakeBy({ items: [{ data: page1 }, { data: page2 }] });
    const items = await new SupabaseDataSource(client, "t1").loadItems();
    expect(items).toHaveLength(1300);
    const itemCalls = calls.filter((c) => c.table === "items");
    expect(itemCalls).toHaveLength(2);
    for (const c of itemCalls) {
      expect(c.table).toBe("items");
      expect(has(c, "eq", "tenant_id", "t1")).toBe(true);
      expect(has(c, "is", "cycle_id", null)).toBe(true);
      expect(has(c, "order", "stack_rank", { ascending: true })).toBe(true);
    }
    expect(has(itemCalls[0]!, "range", 0, PAGE_SIZE - 1)).toBe(true);
    expect(has(itemCalls[1]!, "range", PAGE_SIZE, 2 * PAGE_SIZE - 1)).toBe(true);
  });

  it("also reads the calculated view and every related table, each filtered by tenant", async () => {
    const { client, calls } = fakeBy({ items: { data: [row(1)] } });
    await new SupabaseDataSource(client, "t1").loadItems();
    // all of them are asked for at once, so the set matters, not the order
    expect(calls.map((c) => c.table ?? `rpc ${c.rpc}`).sort()).toEqual(["items", "items_computed", "item_tags", "item_attachments", "item_relations", "teams", "item_teams", "rpc tenant_directory", "tenant_members", "item_github_links", "item_jira_links", "item_jira_tree", "projects", "rpc item_alignment_results"].sort());
    for (const c of calls.filter((x) => x.table)) expect(has(c, "eq", "tenant_id", "t1"), String(c.table)).toBe(true);
    expect(calls.find((c) => c.rpc === "tenant_directory")!.ops).toEqual([["args", [{ p_tenant: "t1" }]]]); // the people of this workspace only
  });

  it("asks for all its tables at once, not one after the other (the load takes the slowest request, not the sum)", async () => {
    let inFlight = 0, peak = 0;
    const make = () => new Proxy({}, {
      get(_t, prop) {
        if (prop === "then") return (resolve: (v: unknown) => void) => { inFlight++; peak = Math.max(peak, inFlight); setTimeout(() => { inFlight--; resolve({ data: [], error: null }); }, 5); };
        return () => make();
      },
    });
    const client = { from: () => make(), rpc: () => make() } as unknown as SupabaseClient;
    await new SupabaseDataSource(client, "t1").loadItems();
    expect(peak).toBeGreaterThanOrEqual(13);
  });

  it("records how long each request took, under its step name, for the load-time readout", async () => {
    const { perfLoadStart, perfLoadReady } = await import("@/lib/perf");
    const started = perfLoadStart();
    const { client } = fakeBy({ items: { data: [row(1)] } });
    const items = await new SupabaseDataSource(client, "t1").loadItems();
    const entry = perfLoadReady("portfolio", started, items.length);
    expect(Object.keys(entry.steps).sort()).toEqual(["attachments", "computed", "crowd", "directory", "github_links", "item_teams", "items", "jira_epics", "jira_links", "members", "projects", "relations", "tags", "teams"]);
    expect(entry.items).toBe(1);
  });

  it("names the project field home_project, drops internal columns and shows related values as text", async () => {
    const { client } = fakeBy({
      items: { data: [row(1), row(2)] },
      items_computed: { data: [{ id: "i1", value_weighted: "1080.45", time_discovery_days: null, locked_by_source: false }] },
      item_tags: { data: [{ item_id: "i1", kind: "tag", value: "b" }, { item_id: "i1", kind: "tag", value: "a" }, { item_id: "i1", kind: "segment", value: "EU" }] },
      item_attachments: { data: [{ item_id: "i1", kind: "link", name: "PRD", url: "https://x.test" }] },
      item_relations: { data: [{ item_id: "i1", related_item_id: "i2", kind: "depends_on" }] },
      teams: { data: [{ id: "tm", name: "Core" }] },
      item_teams: { data: [{ item_id: "i1", team_id: "tm" }] },
    });
    const [a, b] = await new SupabaseDataSource(client, "t1").loadItems();
    expect(a).toMatchObject({ home_project: "p", tags: "b, a", target_segments: "EU", artifacts: "PRD (https://x.test)", depends_on: "R-2", contributing_teams: "Core", value_weighted: 1080.45, locked_by_source: false });
    expect(a).not.toHaveProperty("tenant_id");
    expect(a).not.toHaveProperty("home_project_id");
    expect(a).toHaveProperty("product_manager", null); // read from owner_user_id
    expect(a).toHaveProperty("g2m_date_est", null); // read from end_date
    expect(a).not.toHaveProperty("owner_user_id");
    expect(b).toMatchObject({ tags: null, depends_on: null });
  });

  it("works out Last Synced and Synced With from the GitHub link, the item's own sync mark and the linked board", async () => {
    const linked = { ...row(1), last_synced_at: "2026-10-27T12:00:00Z" };
    const { client, calls } = fakeBy({
      items: { data: [linked, row(2)] },
      item_github_links: { data: [{ item_id: "i1", mode: "push", repo_full_name: "Acme/App", issue_number: 38, sync_state: "synced", last_pushed_at: "2026-10-27T10:00:00Z", gh_synced_at: "2026-10-27T11:00:00Z", project_item_id: "PVTI_1", gh_state: "open" }] },
      item_jira_links: { data: [{ item_id: "i1", mode: "push", issue_key: "PLAT-1", sync_checked_at: null, jira_updated_at: null, jira_status: "In Review" }, { item_id: "i2", mode: "follow", issue_key: "PLAT-12", sync_checked_at: "2026-11-03T09:00:00Z", jira_updated_at: null, jira_status: "Project Closed" }] },
      projects: { data: [{ id: "p", github_board: { title: "Product Velocity roadmap" } }] },
    });
    const [a, b] = await new SupabaseDataSource(client, "t1").loadItems();
    expect(a).toMatchObject({ last_synced: "2026-10-27T12:00:00Z", synced_with: 'GitHub · Acme/App · board "Product Velocity roadmap"', tracker_ownership: "Product Velocity" });
    // an initiative linked to a Jira issue shows the Jira key, who owns it and the last sync; an initiative has one tracker, so GitHub wins for i1
    expect(b).toMatchObject({ last_synced: "2026-11-03T09:00:00Z", synced_with: "Jira · PLAT-12 · follows it, read-only", tracker_ownership: "Tracker (read only)" });
    // Tracker Status (#480): Jira's status name, GitHub's board status or the state of the issue; an initiative with both shows Jira's
    expect(a).toMatchObject({ tracker_status: "In Review" });
    expect(b).toMatchObject({ tracker_status: "Project Closed" });
    expect(a).not.toHaveProperty("last_synced_at"); // the raw column stays internal
    expect(calls.find((c) => c.table === "items_computed")!.ops.map(([, args]) => String(args[0])).join(",")).not.toContain("synced_with"); // not asked of the view
  });

  it("Tracker Status of an initiative linked ABOVE Epic says what its epics add up to, not its own (empty) Jira status, and never \"Not linked\" (issue 735)", async () => {
    const { client } = fakeBy({
      items: { data: [row(1), row(2)] },
      item_jira_links: { data: [
        { item_id: "i1", mode: "push", issue_key: "RR-7", sync_checked_at: null, jira_updated_at: null, jira_status: null, issue_level: 2 }, // a Jira Initiative: its own status is never applied
        { item_id: "i2", mode: "follow", issue_key: "PLAT-12", sync_checked_at: null, jira_updated_at: null, jira_status: "In Review", issue_level: 1 }, // an epic-level link: its own status
      ] },
      item_jira_tree: { data: [{ item_id: "i1", status_category: "done" }, { item_id: "i1", status_category: "indeterminate" }, { item_id: "i2", status_category: "done" }] }, // level 1
    });
    const [a, b] = await new SupabaseDataSource(client, "t1").loadItems();
    expect(a).toMatchObject({ tracker_status: "1 of 2 epics done", tracker_status_category: "indeterminate" });
    expect(b).toMatchObject({ tracker_status: "In Review", tracker_status_category: null });
  });

  it("keeps text values of GitHub-driven columns as text (Delivery Status \"Done\", Tracker State \"Open\"), and still turns numbers into numbers", async () => {
    const { client } = fakeBy({ items: { data: [{ ...row(1), gh_project_status: "Done", gh_state: "Open", delivery_progress_pct: "46.00", issues_total: 7 }] } });
    const [a] = await new SupabaseDataSource(client, "t1").loadItems();
    expect(a).toMatchObject({ gh_project_status: "Done", gh_state: "Open", delivery_progress_pct: 46, issues_total: 7 });
  });
  it("turns numeric strings into numbers", async () => {
    const { client } = fakeBy({ items: { data: [row(1)] } });
    const [item] = await new SupabaseDataSource(client, "t1").loadItems();
    expect([item!.value_12m, item!.delivery_progress_pct, item!.kr_target, item!.confidence]).toEqual([1200.5, 40, 7, "High"]);
  });

  it("stops after one short page, and fails with a readable message", async () => {
    const one = fakeBy({ items: { data: [row(1)] } });
    await new SupabaseDataSource(one.client, "t1").loadItems();
    expect(one.calls.filter((c) => c.table === "items")).toHaveLength(1);
    const bad = fakeBy({ items: { error: { code: "42501", message: "denied" } } });
    await expect(new SupabaseDataSource(bad.client, "t1").loadItems()).rejects.toThrow(/permission/);
  });
});

describe("updateField", () => {
  it("updates one column of one item in the tenant and asks for the row back", async () => {
    const { client, calls } = fake([{ data: [{ id: "i1" }] }]);
    const r = await new SupabaseDataSource(client, "t1").updateField("i1", "health", "At Risk");
    expect(r).toEqual({ ok: true });
    const c = calls[0]!;
    expect(has(c, "update", { health: "At Risk" })).toBe(true);
    expect(has(c, "eq", "tenant_id", "t1")).toBe(true);
    expect(has(c, "eq", "id", "i1")).toBe(true);
    expect(has(c, "select", "id")).toBe(true);
  });

  it("an update that touches no row is an error (no permission, or the item is gone)", async () => {
    const { client } = fake([{ data: [] }]);
    const r = await new SupabaseDataSource(client, "t1").updateField("i1", "initiative_name", "x");
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(/removed|cannot edit/);
  });

  it("an undo only happens if the stored value is still the expected one", async () => {
    const withValue = fake([{ data: [{ id: "i1" }] }]);
    await new SupabaseDataSource(withValue.client, "t1").updateField("i1", "health", "On Track", { expected: "At Risk" });
    expect(has(withValue.calls[0]!, "eq", "health", "At Risk")).toBe(true);
    const withNull = fake([{ data: [{ id: "i1" }] }]);
    await new SupabaseDataSource(withNull.client, "t1").updateField("i1", "moscow", "Must", { expected: null });
    expect(has(withNull.calls[0]!, "is", "moscow", null)).toBe(true);
    const lost = fake([{ data: [] }]);
    const r = await new SupabaseDataSource(lost.client, "t1").updateField("i1", "health", "x", { expected: "At Risk" });
    expect(r).toMatchObject({ ok: false, conflict: true });
  });

  it("maps database errors to plain words", async () => {
    const { client } = fake([{ error: { code: "23514", message: "check" } }]);
    const r = await new SupabaseDataSource(client, "t1").updateField("i1", "value_12m", -5);
    expect(r).toEqual({ ok: false, error: "that value is not allowed" });
  });
});

describe("column names", () => {
  it("writes the project field to home_project_id and every other field to its own column", async () => {
    const a = fake([{ data: [{ id: "i1" }] }]);
    await new SupabaseDataSource(a.client, "t1").updateField("i1", "home_project", "p2");
    expect(has(a.calls[0]!, "update", { home_project_id: "p2" })).toBe(true);
    const b = fake([{ data: [{ id: "i1" }] }]);
    await new SupabaseDataSource(b.client, "t1").updateField("i1", "home_project", "p1", { expected: "p2" });
    expect(has(b.calls[0]!, "eq", "home_project_id", "p2")).toBe(true);
    const c = fake([{ data: [{ id: "i1" }] }]);
    await new SupabaseDataSource(c.client, "t1").updateField("i1", "product_manager", "u1");
    expect(has(c.calls[0]!, "update", { owner_user_id: "u1" })).toBe(true);
    const d = fake([{ data: [{ id: "i1" }] }]);
    await new SupabaseDataSource(d.client, "t1").updateField("i1", "g2m_date_est", "2027-03-31");
    expect(has(d.calls[0]!, "update", { end_date: "2027-03-31" })).toBe(true);
  });
});

describe("createMany and deleteItems", () => {
  it("inserts all rows in one request with browser-chosen ids and returns what the database assigned", async () => {
    const { client, calls } = fake([{ data: [{ id: "n1", item_code: "R-12", stack_rank: "12" }, { id: "n2", item_code: "R-13", stack_rank: 13 }] }]);
    const r = await new SupabaseDataSource(client, "t1").createMany([
      { id: "n1", initiative_name: "Faster", home_project: "p1", product_manager: "u1", effort: "M", moscow: "Should" },
      { id: "n2", initiative_name: "Second", home_project: "p2", g2m_date_est: "2027-03-31", value_12m: 5 },
    ]);
    expect(r).toEqual({ ok: true, items: [{ id: "n1", item_code: "R-12", stack_rank: 12 }, { id: "n2", item_code: "R-13", stack_rank: 13 }] });
    expect(calls).toHaveLength(1);
    expect(has(calls[0]!, "insert", [
      { tenant_id: "t1", id: "n1", initiative_name: "Faster", home_project_id: "p1", owner_user_id: "u1", effort: "M", moscow: "Should" },
      { tenant_id: "t1", id: "n2", initiative_name: "Second", home_project_id: "p2", end_date: "2027-03-31", value_12m: 5 },
    ])).toBe(true);
  });
  it("an import is sent through the client that labels writes as import", async () => {
    const ui = fake([{ data: [] }]);
    const imp = fake([{ data: [{ id: "n1", item_code: "R-1", stack_rank: 1 }] }]);
    const src = new SupabaseDataSource(ui.client, "t1", imp.client);
    await src.createMany([{ id: "n1", initiative_name: "x", home_project: "p" }], { via: "import" });
    expect(ui.calls).toHaveLength(0);
    expect(imp.calls).toHaveLength(1);
    await src.createMany([{ id: "n2", initiative_name: "y", home_project: "p" }]);
    expect(ui.calls).toHaveLength(1);
  });
  it("turns an insert error into words", async () => {
    const { client } = fake([{ error: { code: "23514" } }]);
    expect(await new SupabaseDataSource(client, "t1").createMany([{ id: "n1", initiative_name: "x", home_project: "p" }])).toEqual({ ok: false, error: "that value is not allowed" });
  });
  it("undo of an add calls discard_new_items once, and reports the first reason when one cannot be taken back", async () => {
    const { client, calls } = fake([{ data: [{ id: "n1", ok: true, reason: null }, { id: "n2", ok: true, reason: null }] }]);
    expect(await new SupabaseDataSource(client, "t1").deleteItems(["n1", "n2"])).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.rpc).toBe("discard_new_items");
    expect(calls[0]!.ops[0]![1]).toEqual([{ p_ids: ["n1", "n2"] }]);
    const late = fake([{ data: [{ id: "n1", ok: false, reason: "Only the person who just added it can take it back; use Delete instead." }] }]);
    expect(await new SupabaseDataSource(late.client, "t1").deleteItems(["n1"])).toEqual({ ok: false, error: "Only the person who just added it can take it back; use Delete instead." });
  });
});

describe("Trash", () => {
  it("trashItems sends one delete_items request and lists the items that could not be deleted", async () => {
    const { client, calls } = fake([{ data: [{ id: "a", ok: true, reason: null }, { id: "b", ok: false, reason: "It is already in the Trash." }] }]);
    expect(await new SupabaseDataSource(client, "t1").trashItems(["a", "b"])).toEqual({ ok: true, failed: [{ id: "b", reason: "It is already in the Trash." }] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.rpc).toBe("delete_items");
    expect(calls[0]!.ops[0]![1]).toEqual([{ p_ids: ["a", "b"] }]);
  });
  it("restoreItems returns the rank each item came back at", async () => {
    const { client, calls } = fake([{ data: [{ id: "a", ok: true, reason: null, stack_rank: "4" }, { id: "b", ok: false, reason: "It is not in the Trash.", stack_rank: null }] }]);
    expect(await new SupabaseDataSource(client, "t1").restoreItems(["a", "b"])).toEqual({ ok: true, restored: [{ id: "a", stack_rank: 4 }], failed: [{ id: "b", reason: "It is not in the Trash." }] });
    expect(calls[0]!.rpc).toBe("restore_items");
  });
  it("purgeItems calls purge_items", async () => {
    const { client, calls } = fake([{ data: [{ id: "a", ok: true, reason: null }] }]);
    expect(await new SupabaseDataSource(client, "t1").purgeItems(["a"])).toEqual({ ok: true, failed: [] });
    expect(calls[0]!.rpc).toBe("purge_items");
  });
  it("loadTrash reads trashed_items for this workspace", async () => {
    const { client, calls } = fake([{ data: [{ id: "a", item_code: "R-02", initiative_name: "Old", home_project_id: "p1", theme: null, stack_rank: 2, created_by: "u1", deleted_at: "2027-04-13T10:00:00Z", deleted_by: "u2" }] }]);
    const r = await new SupabaseDataSource(client, "t1").loadTrash();
    expect(r).toEqual([{ id: "a", item_code: "R-02", initiative_name: "Old", home_project: "p1", theme: null, stack_rank: 2, created_by: "u1", deleted_at: "2027-04-13T10:00:00Z", deleted_by: "u2" }]);
    expect(calls[0]!.rpc).toBe("trashed_items");
    expect(calls[0]!.ops[0]![1]).toEqual([{ p_tenant: "t1" }]);
  });
  it("a failed request is turned into words", async () => {
    const { client } = fake([{ error: { code: "PV004", message: "Claude and service accounts cannot delete, restore or remove items; ask a person" } }]);
    expect(await new SupabaseDataSource(client, "t1").trashItems(["a"])).toMatchObject({ ok: false });
  });
  it("loadItems remembers who added each item (for who may delete it) and fills the Creator column", async () => {
    const r = { ...row(1), created_by: "u9", deleted_at: null, deleted_by: null };
    const { client } = fakeBy({ items: { data: [r] } });
    const items = await new SupabaseDataSource(client, "t1").loadItems();
    expect((items[0] as Record<string, unknown>)._created_by).toBe("u9");
    expect((items[0] as Record<string, unknown>).created_by).toBe("u9");
    expect(items[0]).not.toHaveProperty("deleted_at");
  });
});

describe("moveItem and friendlyError", () => {
  it("calls the move_item function", async () => {
    const { client, calls } = fake([{}]);
    expect(await new SupabaseDataSource(client, "t1").moveItem("i1", 3)).toEqual({ ok: true });
    expect(calls[0]!.rpc).toBe("move_item");
    expect(calls[0]!.ops[0]![1]).toEqual([{ p_item: "i1", p_new_rank: 3 }]);
  });
  it("explains common errors", () => {
    expect(friendlyError({ code: "42501" })).toMatch(/permission/);
    expect(friendlyError({ code: "23503" })).toMatch(/does not exist/);
    expect(friendlyError({ message: "TypeError: Failed to fetch" })).toMatch(/connection/);
    expect(friendlyError(null)).toBe("unknown error");
  });
});

describe("list fields of one item", () => {
  it("loadRelated reads tags, links, relations and teams of this item in this tenant", async () => {
    const { client, calls } = fake([
      { data: [{ kind: "tag", value: "urgent" }, { kind: "segment", value: "SMB" }, { kind: "target_scope", value: "EU" }] },
      { data: [{ name: "PRD", url: "https://x.test/prd", shared: true }] },
      { data: [{ related_item_id: "i2", kind: "depends_on" }, { related_item_id: "i3", kind: "related_to" }] },
      { data: [{ team_id: "t9" }] },
      { data: { assignee_ids: ["u1", "u2"] } },
    ]);
    const r = await new SupabaseDataSource(client, "t1").loadRelated("i1");
    expect(r).toMatchObject({ tags: ["urgent"], target_segments: ["SMB"], target_scope: ["EU"], live_scope: [], artifacts: [{ label: "PRD", url: "https://x.test/prd" }], depends_on: ["i2"], related_to: ["i3"], contributing_teams: ["t9"], assignees: ["u1", "u2"] });
    for (const c of calls) expect(has(c, "eq", "tenant_id", "t1") && (has(c, "eq", "item_id", "i1") || (c.table === "items" && has(c, "eq", "id", "i1")))).toBe(true); // the item itself holds its assignees
  });

  it("setRelated for assignees goes through the database function, which checks the role and the workspace", async () => {
    const ok = fake([{ data: null }]);
    expect(await new SupabaseDataSource(ok.client, "t1").setRelated("i1", "assignees", ["u1", "u2"])).toEqual({ ok: true });
    expect(ok.calls[0]).toMatchObject({ rpc: "set_item_assignees", ops: [["args", [{ p_item: "i1", p_user_ids: ["u1", "u2"] }]]] });
    const refused = fake([{ error: { message: "Only a creator or admin can change assignees.", code: "42501" } }]);
    expect(await new SupabaseDataSource(refused.client, "t1").setRelated("i1", "assignees", ["u1"])).toMatchObject({ ok: false });
  });

  it("shows the assignees as emails, with the GitHub logins nobody is matched to", async () => {
    const withPeople = { ...row(1), assignee_ids: ["u1", "u2"] };
    const { client } = fakeBy({
      items: { data: [withPeople] },
      tenant_directory: { data: [{ user_id: "u1", email: "ana@acme.test" }, { user_id: "u2", email: "ben@acme.test" }] },
      tenant_members: { data: [{ user_id: "u1", github_username: "Ana-GH" }, { user_id: "u2", github_username: null }] },
      item_github_links: { data: [{ item_id: "i1", mode: "push", repo_full_name: "Acme/App", issue_number: 1, sync_state: "synced", last_pushed_at: null, gh_synced_at: null, project_item_id: null, gh_assignees: ["ana-gh", "stranger"] }] },
    });
    const [a] = await new SupabaseDataSource(client, "t1").loadItems();
    expect(a!.assignees).toBe("ana@acme.test, ben@acme.test, @stranger"); // ana-gh is matched to a member, stranger is not
  });

  it("setRelated for tags deletes the removed rows and inserts the new ones, in the right kind", async () => {
    const { client, calls } = fake([{ data: [{ id: "r1", value: "old" }, { id: "r2", value: "keep" }] }, { data: null }, { data: null }]);
    const r = await new SupabaseDataSource(client, "t1").setRelated("i1", "target_segments", ["Keep", "New"]);
    expect(r).toEqual({ ok: true });
    expect(has(calls[0]!, "eq", "kind", "segment")).toBe(true);
    const del = calls.find((c) => c.ops.some(([o]) => o === "delete"))!;
    expect(has(del, "in", "id", ["r1"])).toBe(true);
    const ins = calls.find((c) => c.ops.some(([o]) => o === "insert"))!;
    expect(has(ins, "insert", [{ tenant_id: "t1", item_id: "i1", kind: "segment", value: "New" }])).toBe(true);
  });

  it("setRelated for relations and teams uses their tables and the item's tenant", async () => {
    const rel = fake([{ data: [] }, { data: null }]);
    await new SupabaseDataSource(rel.client, "t1").setRelated("i1", "depends_on", ["i2"]);
    expect(rel.calls[0]!.table).toBe("item_relations");
    expect(has(rel.calls[1]!, "insert", [{ tenant_id: "t1", item_id: "i1", kind: "depends_on", related_item_id: "i2" }])).toBe(true);
    const tm = fake([{ data: [{ id: "x", team_id: "t1" }] }, { data: null }, { data: null }]);
    await new SupabaseDataSource(tm.client, "t1").setRelated("i1", "contributing_teams", ["t2"]);
    expect(tm.calls[0]!.table).toBe("item_teams");
  });

  it("setRelated for links matches by label and address", async () => {
    const { client, calls } = fake([{ data: [{ id: "l1", name: "PRD", url: "https://x.test/prd", shared: true }] }, { data: null }, { data: [{ id: "l1", name: "PRD", url: "https://x.test/prd", shared: true }] }]);
    await new SupabaseDataSource(client, "t1").setRelated("i1", "artifacts", [{ label: "PRD", url: "https://x.test/prd" }, { label: "", url: "https://y.test" }]);
    expect(calls.some((c) => c.ops.some(([o]) => o === "delete"))).toBe(false);
    expect(has(calls[1]!, "insert", [{ tenant_id: "t1", item_id: "i1", kind: "link", name: "", url: "https://y.test", shared: true, doc_kind: null }])).toBe(true);
  });

  it("loadRelated returns the document kind of a link when it has one (issue #693)", async () => {
    const { client } = fake([{ data: [] }, { data: [{ name: "Business case", url: "https://x.test/bc", shared: true, doc_kind: "business_case" }, { name: "Plain", url: "https://x.test/p", shared: false, doc_kind: null }] }, { data: [] }, { data: [] }, { data: { assignee_ids: [] } }]);
    const r = await new SupabaseDataSource(client, "t1").loadRelated("i1");
    expect(r.artifacts).toEqual([{ label: "Business case", url: "https://x.test/bc", kind: "business_case" }, { label: "Plain", url: "https://x.test/p", shared: false }]);
  });

  it("setRelated saves the kind of a new link, and changes the kind of a link that stayed", async () => {
    const stayed = { id: "l1", name: "PRD", url: "https://x.test/prd", shared: true, doc_kind: null };
    const { client, calls } = fake([{ data: [stayed] }, { data: null }, { data: [stayed] }, { data: null }]);
    const r = await new SupabaseDataSource(client, "t1").setRelated("i1", "artifacts", [{ label: "PRD", url: "https://x.test/prd", kind: "prd" }, { label: "GTM", url: "https://y.test", kind: "go_to_market" }]);
    expect(r).toEqual({ ok: true });
    expect(has(calls[1]!, "insert", [{ tenant_id: "t1", item_id: "i1", kind: "link", name: "GTM", url: "https://y.test", shared: true, doc_kind: "go_to_market" }])).toBe(true);
    expect(has(calls[3]!, "update", { shared: true, doc_kind: "prd" })).toBe(true);
    expect(has(calls[3]!, "eq", "id", "l1")).toBe(true);
  });

  it("setRelated reports a database error in words", async () => {
    const { client } = fake([{ data: [] }, { error: { code: "42501" } }]);
    expect(await new SupabaseDataSource(client, "t1").setRelated("i1", "tags", ["a"])).toEqual({ ok: false, error: "you do not have permission to change this" });
  });

  it("loadActivity calls item_activity and maps the rows", async () => {
    const { client, calls } = fake([{ data: [{ id: "7", at: "2027-04-14T10:00:00Z", entity: "items", entity_id: "i1", field: "health", old: "On Track", new: "At Risk", actor_id: "u1", via: "UI" }] }]);
    const rows = await new SupabaseDataSource(client, "t1").loadActivity("i1");
    expect(calls[0]!.rpc).toBe("item_activity");
    expect(rows).toEqual([{ id: 7, at: "2027-04-14T10:00:00Z", entity: "items", entityId: "i1", field: "health", old: "On Track", new: "At Risk", actorId: "u1", via: "UI" }]);
  });
});

describe("what the crowd said (issue #393)", () => {
  const dbRow = (over: Record<string, unknown>) => ({ item_id: "i1", session_id: "s1", session_name: "Q1", method: "coins", closed_at: "2027-01-10T10:00:00Z", place: 2, tied: false, score: "71.40", of_items: 8, voters: 12, contested: false, high_group: null, low_group: null, spread: null, consensus: "88.00", ...over });

  it("fills the four Crowd columns from the latest closed session of each initiative", async () => {
    const { client, calls } = fakeBy({ items: { data: [row(1), row(2)] }, item_alignment_results: { data: [dbRow({}), dbRow({ session_id: "s0", closed_at: "2026-10-01T10:00:00Z", place: 5, score: "10" })] } });
    const items = await new SupabaseDataSource(client, "t1").loadItems();
    expect(items[0]).toMatchObject({ crowd_rank: 2, crowd_score: 71.4, crowd_consensus: 88, crowd_votes: 12 });
    expect(items[1]!.crowd_rank ?? null).toBeNull(); // no result: the view's empty value stays
    expect(calls.find((c) => c.rpc === "item_alignment_results")).toMatchObject({ rpc: "item_alignment_results", ops: [["args", [{ p_tenant: "t1" }]]] }); // this workspace only, every initiative
  });

  it("loadCrowd asks for one initiative of this workspace and maps the rows", async () => {
    const { client, calls } = fake([{ data: [dbRow({ contested: true, high_group: "Eng", low_group: "Sales", spread: "60" })] }]);
    const rows = await new SupabaseDataSource(client, "t1").loadCrowd("i1");
    expect(calls[0]).toMatchObject({ rpc: "item_alignment_results", ops: [["args", [{ p_tenant: "t1", p_item: "i1" }]]] });
    expect(rows[0]).toMatchObject({ itemId: "i1", sessionName: "Q1", place: 2, contested: true, highGroup: "Eng", lowGroup: "Sales", spread: 60 });
  });

  it("an older database without the function gives no results instead of stopping the grid; other errors are shown", async () => {
    const missing = fake([{ error: { code: "PGRST202", message: "Could not find the function" } }]);
    expect(await new SupabaseDataSource(missing.client, "t1").loadCrowd()).toEqual([]);
    const broken = fake([{ error: { code: "XX000", message: "boom" } }]);
    await expect(new SupabaseDataSource(broken.client, "t1").loadCrowd()).rejects.toThrow("boom");
  });
});

describe("what admins decided (issue #397)", () => {
  it("loadDecisions asks for one initiative of this workspace and maps the rows", async () => {
    const { client, calls } = fake([{ data: [{ session_id: "s1", session_name: "Q1", applied_at: "2027-03-01T10:00:00Z", from_rank: 9, to_rank: "5", crowd_rank: 2, reason: "Contract date" }] }]);
    const rows = await new SupabaseDataSource(client, "t1").loadDecisions("i1");
    expect(calls[0]).toMatchObject({ rpc: "item_alignment_decisions", ops: [["args", [{ p_tenant: "t1", p_item: "i1" }]]] });
    expect(rows).toEqual([{ sessionId: "s1", sessionName: "Q1", appliedAt: "2027-03-01T10:00:00Z", fromRank: 9, toRank: 5, crowdRank: 2, reason: "Contract date" }]);
  });
  it("gives none before the database has the function, and shows other errors", async () => {
    expect(await new SupabaseDataSource(fake([{ error: { code: "42883", message: "no function" } }]).client, "t1").loadDecisions("i1")).toEqual([]);
    await expect(new SupabaseDataSource(fake([{ error: { code: "XX000", message: "boom" } }]).client, "t1").loadDecisions("i1")).rejects.toThrow("boom");
  });
});
