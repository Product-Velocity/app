import type { SupabaseClient } from "@supabase/supabase-js";
import { epicsStatusOf, FIELDS, crowdFields, latestCrowd, toCrowdRow, toRankDecision, type CrowdRow, type DocKind, type RankDecision, FIELD_BY_KEY, KEY_BY_COLUMN, columnOnItems, emptyRelated, lastSyncedAt, localToday, scheduleVariancePp, syncedWith, trackerOwnership, trackerStatusOf, type SyncLink, type ActivityRow, type JiraStatusRecord, type EditableField, type Link, type RelatedField, type RelatedValues } from "@pv/domain";
import type { BatchResult, CreateManyResult, NewItem, PortfolioDataSource, RestoreResult, SaveResult } from "./data-source";
import { perfStep } from "@/lib/perf";
import { lightTree, type LightIssue } from "@/lib/atlassian/light-tree";
import type { IssueTreeRow, JiraEpicRequestRow, JiraTreeRow, LoadedItem, LookupPerson, TrashedItem } from "./types";

/** Supabase returns at most 1,000 rows per request, so a 2,000-item workspace needs several pages. */
export const PAGE_SIZE = 1000;

type DbError = { code?: string; message?: string } | null;

export function friendlyError(error: DbError): string {
  switch (error?.code) {
    case "42501": return "you do not have permission to change this";
    case "23514": return "that value is not allowed";
    case "23503": return "that project or person does not exist in this workspace";
    case "PV004": return "Claude and service accounts cannot set rank, value or decision";
  }
  const m = error?.message ?? "";
  if (/failed to fetch|network|load failed/i.test(m)) return "could not reach the server, check your connection";
  return m || "unknown error";
}

/** Postgres returns numeric columns as strings. Only a string that is a number becomes one: a GitHub-driven column of type "Computed" can hold words (Delivery Status "Done", GitHub State "Open"). */
const asNumber = (v: unknown) => (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);
const NUMERIC = new Set(FIELDS.filter((f) => f.type === "Number" || f.type === "Currency" || f.type === "Computed").map((f) => f.key));
/** Computed values come from the items_computed view; the browser works out project_rank itself after a re-rank. */
const COMPUTED_KEYS = FIELDS.filter((f) => f.storage.startsWith("Computed") && f.key !== "project_rank").map((f) => f.key); // "Derived in the app" fields are not in the view
const INTERNAL_COLUMNS = new Set(["tenant_id", "cycle_id", "created_by", "updated_at", "last_edited_by", "github_issue_url", "last_synced_at", "created_via", "deleted_at", "deleted_by"]);

const dbColumn = (field: string) => {
  const f = FIELD_BY_KEY[field];
  return (f && columnOnItems(f)) ?? field;
};

export class SupabaseDataSource implements PortfolioDataSource {
  /** `importClient` sends the header that labels writes as "import" in the audit log. */
  constructor(private readonly client: SupabaseClient, private readonly tenantId: string, private readonly importClient: SupabaseClient = client) {}

  /** Every row of a table or view for this tenant, page by page. */
  private async fetchAll<T>(table: string, columns: string, order: string[] = ["id"], onlyDefaultCycle = false): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      let q = this.client.from(table).select(columns).eq("tenant_id", this.tenantId); // always filter by tenant (index + fast policy, spike S7)
      if (onlyDefaultCycle) q = q.is("cycle_id", null);
      for (const o of order) q = q.order(o, { ascending: true });
      const { data, error } = await q.range(from, from + PAGE_SIZE - 1);
      if (error) throw new Error(friendlyError(error));
      out.push(...((data ?? []) as unknown as T[]));
      if (!data || data.length < PAGE_SIZE) break;
    }
    return out;
  }

  async loadItems(): Promise<LoadedItem[]> {
    // Every table the grid needs is asked for at once: the requests do not depend on each other, only the joining below does.
    // (They used to run one after another, so the load took the sum of about fourteen round trips instead of the slowest one.)
    // Each request is timed under a step name for the load-time readout (lib/perf.ts).
    const projectsRead = perfStep("projects", this.fetchAll<{ id: string; github_board: { title?: unknown } | null }>("projects", "id,github_board"))
      .then((r) => ({ ok: true as const, rows: r }), (e: unknown) => ({ ok: false as const, error: e }));
    const [rows, computed, tagRows, attachmentRows, relationRows, teamRows, itemTeamRows, directoryRes, memberRows, githubRows, jiraRows, epicRows, crowdRows] = await Promise.all([
      perfStep("items", this.fetchAll<Record<string, unknown>>("items", "*", ["stack_rank", "id"], true)),
      // calculated fields (view items_computed)
      perfStep("computed", this.fetchAll<Record<string, unknown>>("items_computed", ["id", ...COMPUTED_KEYS].join(","))),
      // multi-value fields from the related tables, shown as text until the item panel exists
      perfStep("tags", this.fetchAll<{ item_id: string; kind: string; value: string }>("item_tags", "item_id,kind,value", ["item_id", "value"])),
      perfStep("attachments", this.fetchAll<{ item_id: string; kind: string; name: string; url: string | null }>("item_attachments", "item_id,kind,name,url")),
      perfStep("relations", this.fetchAll<{ item_id: string; related_item_id: string; kind: "depends_on" | "related_to" }>("item_relations", "item_id,related_item_id,kind")),
      perfStep("teams", this.fetchAll<{ id: string; name: string }>("teams", "id,name")),
      perfStep("item_teams", this.fetchAll<{ item_id: string; team_id: string }>("item_teams", "item_id,team_id")),
      perfStep("directory", this.client.rpc("tenant_directory", { p_tenant: this.tenantId })),
      perfStep("members", this.fetchAll<{ user_id: string; github_username: string | null }>("tenant_members", "user_id,github_username")),
      // Last Synced and Synced With: derived from the GitHub link of each initiative
      perfStep("github_links", this.fetchAll<{ item_id: string; mode: "push" | "follow"; repo_full_name: string; issue_number: number | null; sync_state: "pending" | "synced" | "error"; last_pushed_at: string | null; gh_synced_at: string | null; project_item_id: string | null; gh_assignees: string[] | null; gh_state: string | null }>("item_github_links", "item_id,mode,repo_full_name,issue_number,sync_state,last_pushed_at,gh_synced_at,project_item_id,gh_assignees,gh_state", ["item_id"])),
      perfStep("jira_links", this.fetchAll<{ item_id: string; mode: "push" | "follow"; issue_key: string; sync_checked_at: string | null; jira_updated_at: string | null; jira_status: string | null; issue_level: number | null }>("item_jira_links", "item_id,mode,issue_key,sync_checked_at,jira_updated_at,jira_status,issue_level")),
      perfStep("jira_epics", this.loadJiraEpicStatuses()),
      // what the crowd said (closed alignment sessions)
      perfStep("crowd", this.loadCrowd()),
    ]);
    const items = new Map<string, Record<string, unknown>>();
    const syncMark = new Map<string, string | null>(); // items.last_synced_at: set when GitHub's changes were applied to the item
    for (const r of rows) {
      syncMark.set(String(r.id), (r.last_synced_at as string | null) ?? null);
      const item: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(r)) {
        if (INTERNAL_COLUMNS.has(k)) continue;
        item[KEY_BY_COLUMN[k] ?? k] = NUMERIC.has(k) && v !== null && v !== undefined ? asNumber(v) : v;
      }
      item._created_by = r.created_by ?? null; // who added it: decides who may delete it
      item.created_by = r.created_by ?? null; // the Creator column (a member id; the grid shows the email)
      items.set(String(r.id), item);
    }

    for (const c of computed) {
      const item = items.get(String(c.id));
      if (!item) continue;
      for (const k of COMPUTED_KEYS) item[k] = c[k] === null || c[k] === undefined ? null : NUMERIC.has(k) ? asNumber(c[k]) : c[k];
    }

    const code = (id: unknown) => String((items.get(String(id)) ?? {}).item_code ?? "");
    const add = (map: Map<string, string[]>, id: unknown, text: string) => {
      const k = String(id);
      map.set(k, [...(map.get(k) ?? []), text]);
    };
    const tags = new Map<string, Map<string, string[]>>();
    for (const t of tagRows) {
      if (!tags.has(t.kind)) tags.set(t.kind, new Map());
      add(tags.get(t.kind)!, t.item_id, t.value);
    }
    const links = new Map<string, string[]>();
    const files = new Map<string, string[]>();
    for (const a of attachmentRows) {
      if (a.kind === "link") add(links, a.item_id, a.name ? `${a.name} (${a.url})` : String(a.url));
      else add(files, a.item_id, a.name);
    }
    const rel = { depends_on: new Map<string, string[]>(), related_to: new Map<string, string[]>() };
    for (const r of relationRows) add(rel[r.kind], r.item_id, code(r.related_item_id));
    const teamNames = new Map<string, string>();
    for (const t of teamRows) teamNames.set(t.id, t.name);
    const teams = new Map<string, string[]>();
    for (const t of itemTeamRows) add(teams, t.item_id, teamNames.get(t.team_id) ?? "unknown team");

    // Assignees: the people assigned here (their emails) and the GitHub logins on the issue that nobody is matched to
    const ghLogins = new Map<string, string[]>();
    const emails = new Map<string, string>();
    for (const d of (directoryRes.data ?? []) as { user_id: string; email: string }[]) emails.set(d.user_id, d.email);
    const usernames = new Set(memberRows.map((m) => m.github_username?.toLowerCase()).filter((u): u is string => !!u));

    const syncLinks = new Map<string, SyncLink>();
    const aboveEpic = new Set<string>();
    const ghState = new Map<string, string | null>(), jiraStatus = new Map<string, string | null>(); // Tracker Status: the tracker's own words
    for (const l of githubRows) {
      if (l.gh_assignees?.length) ghLogins.set(l.item_id, l.gh_assignees);
      ghState.set(l.item_id, l.gh_state);
      syncLinks.set(l.item_id, { mode: l.mode, repo: l.repo_full_name, issueNumber: l.issue_number, syncState: l.sync_state, lastPushedAt: l.last_pushed_at, ghSyncedAt: l.gh_synced_at, hasBoardItem: Boolean(l.project_item_id) });
    }
    // An initiative linked to a Jira issue (and not to GitHub: an initiative has one tracker) shows the Jira key, who owns it and when it was last synced
    for (const l of jiraRows) {
      jiraStatus.set(l.item_id, l.jira_status);
      if ((l.issue_level ?? 0) >= 2) aboveEpic.add(l.item_id); // a Jira Initiative: its epics drive the build, so they also drive Tracker Status
      if (!syncLinks.has(l.item_id)) syncLinks.set(l.item_id, { tracker: "jira", issueKey: l.issue_key, mode: l.mode, repo: "", issueNumber: null, syncState: "synced", lastPushedAt: l.sync_checked_at, ghSyncedAt: null, hasBoardItem: false });
    }
    // an initiative of a read-only Jira project has no Jira issue, only the epics read from the ones listed on it (item_jira_tree, level 1): its Tracker Status says how many are done
    const epicCats = new Map<string, ("new" | "indeterminate" | "done" | null)[]>();
    for (const r of epicRows) if (!jiraStatus.has(r.item_id) || aboveEpic.has(r.item_id)) epicCats.set(r.item_id, [...(epicCats.get(r.item_id) ?? []), r.status_category === "new" || r.status_category === "indeterminate" || r.status_category === "done" ? r.status_category : null]);
    const boardTitle = new Map<string, string>();
    const projectsDone = await projectsRead; // read in parallel above; a failed read matters only when something is linked, as before
    if (syncLinks.size > 0) {
      if (!projectsDone.ok) throw projectsDone.error;
      for (const p of projectsDone.rows) if (typeof p.github_board?.title === "string") boardTitle.set(p.id, p.github_board.title);
    }

    const today = localToday().toISOString().slice(0, 10);
    for (const [id, item] of items) {
      const sl = syncLinks.get(id);
      item.last_synced = lastSyncedAt(sl, syncMark.get(id) ?? null);
      // Schedule Variance (pp) depends on today's date, so it is worked out here and never stored
      item.schedule_variance_pp = scheduleVariancePp(item.delivery_progress_pct as number | null, item.planned_start as string | null, item.g2m_date_est as string | null, today);
      const assigned = (Array.isArray(item.assignees) ? item.assignees : []) as string[];
      item.assignees = [...assigned.map((u) => emails.get(u) ?? "unknown person"), ...(ghLogins.get(id) ?? []).filter((l) => !usernames.has(l.toLowerCase())).map((l) => `@${l}`)].join(", ") || null;
      item.synced_with = syncedWith(sl, boardTitle.get(String(item.home_project)) ?? null) || null;
      item.tracker_ownership = trackerOwnership(sl) || null;
      const epicsStatus = epicsStatusOf(epicCats.get(id) ?? []);
      // an initiative linked ABOVE Epic (a Jira Initiative) says what its epics add up to, like one that only lists epics, never the Initiative's own Jira status (issue 735)
      const ownStatus = trackerStatusOf({ jiraStatus: jiraStatus.get(id), boardStatus: item.gh_project_status as string | null, ghState: ghState.get(id) });
      const byEpics = Boolean(epicsStatus) && (!jiraStatus.has(id) || aboveEpic.has(id));
      item.tracker_status = (aboveEpic.has(id) ? epicsStatus?.text ?? ownStatus : ownStatus ?? epicsStatus?.text) ?? null;
      item.tracker_status_category = byEpics ? epicsStatus!.category : null; // colours the pill of an initiative that only has epics
      item.tags = (tags.get("tag")?.get(id) ?? []).join(", ") || null;
      item.target_scope = (tags.get("target_scope")?.get(id) ?? []).join(", ") || null;
      item.live_scope = (tags.get("live_scope")?.get(id) ?? []).join(", ") || null;
      item.target_segments = (tags.get("segment")?.get(id) ?? []).join(", ") || null;
      item.artifacts = (links.get(id) ?? []).join("; ") || null;
      item.screenshots = (files.get(id) ?? []).join(", ") || null;
      item.depends_on = (rel.depends_on.get(id) ?? []).join("; ") || null;
      item.related_to = (rel.related_to.get(id) ?? []).join("; ") || null;
      item.contributing_teams = (teams.get(id) ?? []).join(", ") || null;
    }
    // the latest crowd result of each initiative fills the four Crowd columns
    for (const [id, r] of latestCrowd(crowdRows)) {
      const item = items.get(id);
      if (item) Object.assign(item, crowdFields(r));
    }
    return [...items.values()] as unknown as LoadedItem[];
  }

  /** The status category of each epic read from Jira (item_jira_tree, level 1), page by page. A missing table or a failed read keeps what was read so far: Tracker Status then stays as it was. */
  private async loadJiraEpicStatuses(): Promise<{ item_id: string; status_category: string | null }[]> {
    const out: { item_id: string; status_category: string | null }[] = [];
    try {
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await this.client.from("item_jira_tree").select("item_id, status_category").eq("tenant_id", this.tenantId).eq("level", 1).order("item_id").order("issue_key").range(from, from + PAGE_SIZE - 1);
        if (error) break;
        out.push(...((data ?? []) as { item_id: string; status_category: string | null }[]));
        if (!data || data.length < PAGE_SIZE) break;
      }
    } catch { /* leave Tracker Status as it was */ }
    return out;
  }

  async addPerson(firstName: string, lastName: string | null, email: string | null): Promise<{ ok: true; person: LookupPerson } | { ok: false; error: string }> {
    const { data, error } = await this.client.rpc("add_person_names", { p_tenant: this.tenantId, p_first: firstName, p_last: lastName, p_email: email });
    if (error || !data) return { ok: false, error: friendlyError(error) };
    return { ok: true, person: { id: String(data), name: lastName ? `${firstName} ${lastName}` : firstName, email, status: "not_invited", userId: null } };
  }

  async updateField(itemId: string, field: EditableField, value: unknown, opts: { expected?: unknown } = {}): Promise<SaveResult> {
    const column = dbColumn(field);
    const guarded = "expected" in opts;
    let q = this.client.from("items").update({ [column]: value }).eq("tenant_id", this.tenantId).eq("id", itemId);
    if (guarded) q = opts.expected === null || opts.expected === undefined ? q.is(column, null) : q.eq(column, opts.expected as never);
    const { data, error } = await q.select("id");
    if (error) return { ok: false, error: friendlyError(error) };
    if (!data || data.length === 0) {
      return guarded
        ? { ok: false, error: "it was changed by someone else in the meantime", conflict: true }
        : { ok: false, error: "the item was removed or you cannot edit it" };
    }
    return { ok: true };
  }

  async createMany(items: NewItem[], opts: { via?: "import" } = {}): Promise<CreateManyResult> {
    const rows = items.map((item) => {
      const row: Record<string, unknown> = { tenant_id: this.tenantId };
      for (const [k, v] of Object.entries(item)) row[k === "id" ? "id" : dbColumn(k)] = v;
      return row;
    });
    const client = opts.via === "import" ? this.importClient : this.client;
    const { data, error } = await client.from("items").insert(rows).select("id,item_code,stack_rank");
    if (error || !data) return { ok: false, error: friendlyError(error) };
    return { ok: true, items: data.map((r) => ({ id: String(r.id), item_code: String(r.item_code), stack_rank: Number(r.stack_rank) })) };
  }

  private async batch(fn: string, itemIds: string[]): Promise<{ ok: true; rows: { id: string; ok: boolean; reason: string | null; stack_rank?: number }[] } | { ok: false; error: string }> {
    const { data, error } = await this.client.rpc(fn, { p_ids: itemIds });
    if (error) return { ok: false, error: friendlyError(error) };
    return { ok: true, rows: (data ?? []) as { id: string; ok: boolean; reason: string | null; stack_rank?: number }[] };
  }
  private failedOf = (rows: { id: string; ok: boolean; reason: string | null }[]) => rows.filter((r) => !r.ok).map((r) => ({ id: r.id, reason: r.reason ?? "unknown reason" }));

  async trashItems(itemIds: string[]): Promise<BatchResult> {
    const r = await this.batch("delete_items", itemIds);
    return r.ok ? { ok: true, failed: this.failedOf(r.rows) } : r;
  }
  async restoreItems(itemIds: string[]): Promise<RestoreResult> {
    const r = await this.batch("restore_items", itemIds);
    return r.ok ? { ok: true, restored: r.rows.filter((x) => x.ok).map((x) => ({ id: x.id, stack_rank: Number(x.stack_rank) })), failed: this.failedOf(r.rows) } : r;
  }
  async purgeItems(itemIds: string[]): Promise<BatchResult> {
    const r = await this.batch("purge_items", itemIds);
    return r.ok ? { ok: true, failed: this.failedOf(r.rows) } : r;
  }
  async loadTrash(): Promise<TrashedItem[]> {
    const { data, error } = await this.client.rpc("trashed_items", { p_tenant: this.tenantId });
    if (error) throw new Error(friendlyError(error));
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r.id), item_code: String(r.item_code), initiative_name: String(r.initiative_name), home_project: String(r.home_project_id),
      theme: (r.theme as string | null) ?? null, stack_rank: Number(r.stack_rank), created_by: (r.created_by as string | null) ?? null,
      deleted_at: String(r.deleted_at), deleted_by: (r.deleted_by as string | null) ?? null,
    }));
  }

  async deleteItems(itemIds: string[]): Promise<SaveResult> {
    const r = await this.batch("discard_new_items", itemIds);
    if (!r.ok) return r;
    const bad = r.rows.find((x) => !x.ok);
    return bad ? { ok: false, error: bad.reason ?? "an item was already removed or you cannot delete it" } : { ok: true };
  }

  async moveItem(itemId: string, toRank: number): Promise<SaveResult> {
    const { error } = await this.client.rpc("move_item", { p_item: itemId, p_new_rank: toRank });
    return error ? { ok: false, error: friendlyError(error) } : { ok: true };
  }

  // ------------------------------------------------------------ list fields of one item (item panel)
  async loadRelated(itemId: string): Promise<RelatedValues> {
    const mine = (table: string, columns: string) => this.client.from(table).select(columns).eq("tenant_id", this.tenantId).eq("item_id", itemId);
    const [tags, links, rels, teams, assigned] = await Promise.all([
      mine("item_tags", "kind,value").order("value"),
      mine("item_attachments", "name,url,shared,doc_kind").eq("kind", "link").order("created_at"),
      mine("item_relations", "related_item_id,kind"),
      mine("item_teams", "team_id"),
      this.client.from("items").select("assignee_ids").eq("tenant_id", this.tenantId).eq("id", itemId).maybeSingle(),
    ]);
    for (const r of [tags, links, rels, teams, assigned]) if (r.error) throw new Error(friendlyError(r.error));
    const out = emptyRelated();
    const TAG_FIELD: Record<string, RelatedField> = { tag: "tags", target_scope: "target_scope", live_scope: "live_scope", segment: "target_segments" };
    for (const t of (tags.data ?? []) as unknown as { kind: string; value: string }[]) { const f = TAG_FIELD[t.kind]; if (f) (out[f] as string[]).push(t.value); }
    out.artifacts = ((links.data ?? []) as unknown as { name: string | null; url: string; shared: boolean; doc_kind: DocKind | null }[])
      .map((l) => ({ label: l.name ?? "", url: l.url, ...(l.doc_kind ? { kind: l.doc_kind } : {}), ...(l.shared === false ? { shared: false } : {}) }));
    for (const r of (rels.data ?? []) as unknown as { related_item_id: string; kind: "depends_on" | "related_to" }[]) out[r.kind].push(r.related_item_id);
    out.contributing_teams = ((teams.data ?? []) as unknown as { team_id: string }[]).map((t) => t.team_id);
    out.assignees = ((assigned.data as { assignee_ids?: string[] } | null)?.assignee_ids ?? []).map(String);
    return out;
  }

  async setRelated(itemId: string, field: RelatedField, value: unknown[]): Promise<SaveResult> {
    if (field === "assignees") {
      // the database checks the role and that everyone is a member of the workspace; the change is audited on the item
      const { error } = await this.client.rpc("set_item_assignees", { p_item: itemId, p_user_ids: value.map(String) });
      return error ? { ok: false, error: friendlyError(error) } : { ok: true };
    }
    const kinds: Partial<Record<RelatedField, string>> = { tags: "tag", target_scope: "target_scope", live_scope: "live_scope", target_segments: "segment" };
    const base = { tenant_id: this.tenantId, item_id: itemId };
    const run = async (table: string, columns: string, filter: Record<string, string>, same: (row: Record<string, unknown>, v: unknown) => boolean, toRow: (v: unknown) => Record<string, unknown>): Promise<SaveResult> => {
      let q = this.client.from(table).select(columns).eq("tenant_id", this.tenantId).eq("item_id", itemId);
      for (const [k, v] of Object.entries(filter)) q = q.eq(k, v);
      const cur = await q;
      if (cur.error) return { ok: false, error: friendlyError(cur.error) };
      const rows = (cur.data ?? []) as unknown as Record<string, unknown>[];
      const gone = rows.filter((r) => !value.some((v) => same(r, v)));
      const fresh = value.filter((v) => !rows.some((r) => same(r, v)));
      if (gone.length > 0) {
        const d = await this.client.from(table).delete().eq("tenant_id", this.tenantId).in("id", gone.map((r) => String(r.id)));
        if (d.error) return { ok: false, error: friendlyError(d.error) };
      }
      if (fresh.length > 0) {
        const i = await this.client.from(table).insert(fresh.map((v) => ({ ...base, ...filter, ...toRow(v) })));
        if (i.error) return { ok: false, error: friendlyError(i.error) };
      }
      return { ok: true };
    };
    if (kinds[field]) {
      const kind = kinds[field]!;
      return run("item_tags", "id,value", { kind }, (r, v) => String(r.value).toLowerCase() === String(v).toLowerCase(), (v) => ({ value: String(v) }));
    }
    if (field === "artifacts") {
      const done = await run("item_attachments", "id,name,url,shared", { kind: "link" }, (r, v) => r.url === (v as Link).url && (r.name ?? "") === (v as Link).label, (v) => ({ name: (v as Link).label, url: (v as Link).url, shared: (v as Link).shared !== false, doc_kind: (v as Link).kind ?? null }));
      if (!done.ok) return done;
      // a link that stayed but was switched to or from "do not share", or was given another document kind (or none)
      const cur = await this.client.from("item_attachments").select("id,url,name,shared,doc_kind").eq("tenant_id", this.tenantId).eq("item_id", itemId).eq("kind", "link");
      if (cur.error) return { ok: false, error: friendlyError(cur.error) };
      for (const r of (cur.data ?? []) as { id: string; url: string; name: string; shared: boolean; doc_kind: string | null }[]) {
        const v = (value as Link[]).find((x) => x.url === r.url && x.label === (r.name ?? ""));
        if (v && ((v.shared !== false) !== r.shared || (v.kind ?? null) !== r.doc_kind)) {
          const u = await this.client.from("item_attachments").update({ shared: v.shared !== false, doc_kind: v.kind ?? null }).eq("tenant_id", this.tenantId).eq("id", r.id);
          if (u.error) return { ok: false, error: friendlyError(u.error) };
        }
      }
      return { ok: true };
    }
    if (field === "depends_on" || field === "related_to") {
      return run("item_relations", "id,related_item_id", { kind: field }, (r, v) => r.related_item_id === v, (v) => ({ related_item_id: String(v) }));
    }
    return run("item_teams", "id,team_id", {}, (r, v) => r.team_id === v, (v) => ({ team_id: String(v) }));
  }

  async loadActivity(itemId: string): Promise<ActivityRow[]> {
    const { data, error } = await this.client.rpc("item_activity", { p_item: itemId });
    if (error) throw new Error(friendlyError(error));
    return ((data ?? []) as { id: string | number; at: string; entity: string; entity_id: string; field: string; old: unknown; new: unknown; actor_id: string | null; via: string }[])
      .map((r) => ({ id: Number(r.id), at: r.at, entity: r.entity, entityId: r.entity_id, field: r.field, old: r.old, new: r.new, actorId: r.actor_id, via: r.via }));
  }

  /** The function is new in migration 20261110004333: an older database gives no results instead of stopping the grid. */
  async loadCrowd(itemId?: string): Promise<CrowdRow[]> {
    const { data, error } = await this.client.rpc("item_alignment_results", { p_tenant: this.tenantId, ...(itemId ? { p_item: itemId } : {}) });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") return [];
      throw new Error(friendlyError(error));
    }
    return ((data ?? []) as Record<string, unknown>[]).map(toCrowdRow);
  }

  /** Admins only (the database returns nothing to anyone else). An older database without the function gives none. */
  async loadDecisions(itemId: string): Promise<RankDecision[]> {
    const { data, error } = await this.client.rpc("item_alignment_decisions", { p_tenant: this.tenantId, p_item: itemId });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") return [];
      throw new Error(friendlyError(error));
    }
    return ((data ?? []) as Record<string, unknown>[]).map(toRankDecision);
  }

  async copyToProject(itemIds: string[], projectId: string) {
    const { data, error } = await this.client.rpc("copy_items_to_project", { p_ids: itemIds, p_project: projectId });
    if (error) return { ok: false as const, error: friendlyError(error) };
    const rows = (data ?? []) as { id: string; ok: boolean; reason: string | null; new_id: string | null; new_code: string | null }[];
    return { ok: true as const, copied: rows.filter((r) => r.ok && r.new_id).map((r) => ({ id: r.new_id!, code: r.new_code ?? "" })), failed: rows.filter((r) => !r.ok).map((r) => ({ id: r.id, reason: r.reason ?? "unknown reason" })) };
  }

  async loadIssueTree(itemId: string): Promise<IssueTreeRow[]> {
    const { data, error } = await this.client.from("item_issue_tree").select("repo_full_name, issue_number, parent_number, level, title, state, state_reason, assignees, created_by, updated_at")
      .eq("tenant_id", this.tenantId).eq("item_id", itemId).order("level").order("issue_number");
    if (error) throw new Error(friendlyError(error));
    return ((data ?? []) as { repo_full_name: string; issue_number: number; parent_number: number | null; level: number; title: string; state: string; state_reason: string | null; assignees: string[]; created_by: string; updated_at: string }[])
      .map((r) => ({ repo: r.repo_full_name, number: r.issue_number, parentNumber: r.parent_number, level: r.level === 2 ? 2 : 1, title: r.title, state: r.state === "closed" ? "closed" : "open", stateReason: r.state_reason, assignees: r.assignees ?? [], createdBy: r.created_by === "app" || r.created_by === "claude" ? r.created_by : "engineer", updatedAt: r.updated_at }));
  }

  async loadJiraStatusChanges(issueKeys: string[], since: string): Promise<JiraStatusRecord[]> {
    if (issueKeys.length === 0) return [];
    const out: JiraStatusRecord[] = [];
    for (let i = 0; i < issueKeys.length; i += 150) {
      const { data, error } = await this.client.from("jira_status_changes").select("issue_key, to_status, changed_at, actor_name").eq("tenant_id", this.tenantId)
        .in("issue_key", issueKeys.slice(i, i + 150)).gte("changed_at", new Date(Date.parse(since) - 2 * 86_400_000).toISOString()).limit(5000);
      if (error) return out; // names are a nice extra: a failed read leaves them out
      out.push(...((data ?? []) as JiraStatusRecord[]));
    }
    return out;
  }
  async loadJiraTree(itemId: string): Promise<JiraTreeRow[]> {
    const { data, error } = await this.client.from("item_jira_tree").select("issue_key, parent_key, level, position, title, issue_type, status, status_category, assignee, html_url, jira_updated_at")
      .eq("tenant_id", this.tenantId).eq("item_id", itemId).order("position");
    // a database that has not got the table yet (the migration is applied by hand) shows an empty list, not an error
    if (error) { if (/item_jira_tree|42P01|PGRST205/.test(`${error.code ?? ""} ${error.message}`)) return []; throw new Error(friendlyError(error)); }
    type R = { issue_key: string; parent_key: string; level: number; position: number; title: string; issue_type: string | null; status: string | null; status_category: string | null; assignee: string | null; html_url: string | null; jira_updated_at: string | null };
    if ((data ?? []).length === 0) return this.loadJiraTreeFromList(itemId);
    return ((data ?? []) as R[]).map((r) => ({
      key: r.issue_key, parentKey: r.parent_key, level: r.level === 2 ? 2 : 1, position: r.position, title: r.title, type: r.issue_type, status: r.status,
      category: r.status_category === "new" || r.status_category === "indeterminate" || r.status_category === "done" ? r.status_category : null,
      assignee: r.assignee, url: r.html_url, updatedAt: r.jira_updated_at,
    }));
  }

  async loadJiraEpicRequests(itemId: string): Promise<JiraEpicRequestRow[]> {
    const { data, error } = await this.client.from("item_jira_epic_requests").select("epic_key, state, last_error, previous_parent").eq("tenant_id", this.tenantId).eq("item_id", itemId).order("epic_key");
    // a database that has not got the table yet shows an empty list, not an error
    if (error) { if (/item_jira_epic_requests|42P01|PGRST205/.test(`${error.code ?? ""} ${error.message}`)) return []; throw new Error(friendlyError(error)); }
    return ((data ?? []) as { epic_key: string; state: "pending" | "linked" | "failed"; last_error: string | null; previous_parent: string | null }[]).map((r) => ({ key: r.epic_key, state: r.state, lastError: r.last_error, previousParent: r.previous_parent }));
  }

  async requestJiraEpics(itemId: string, keys: string[]) {
    const { data, error } = await this.client.rpc("item_request_jira_epics", { p_item: itemId, p_keys: keys });
    if (error) return { ok: false as const, error: friendlyError(error) };
    return { ok: true as const, added: (data ?? []) as string[] };
  }

  async checkJiraEpics(itemId: string, keys?: string[]) {
    const { checkJiraEpics } = await import("@/app/(workspace)/portfolio/jira-epics");
    return checkJiraEpics(itemId, keys);
  }

  async removeJiraEpicRequest(itemId: string, key: string) {
    const { error } = await this.client.rpc("item_remove_jira_epic_request", { p_item: itemId, p_key: key });
    if (error) return { ok: false as const, error: friendlyError(error) };
    return { ok: true as const };
  }

  /** Level-1 children of many initiatives at once (Jira tree and GitHub tree), in small id chunks so no read reaches the row limit. A missing table reads as empty, like loadJiraTree. */
  async loadChildrenBulk(itemIds: string[]) {
    const jira: Record<string, JiraTreeRow[]> = {}, github: Record<string, IssueTreeRow[]> = {};
    for (let i = 0; i < itemIds.length; i += 40) {
      const ids = itemIds.slice(i, i + 40);
      const j = await this.client.from("item_jira_tree").select("item_id, issue_key, parent_key, level, position, title, issue_type, status, status_category, assignee, html_url, jira_updated_at")
        .eq("tenant_id", this.tenantId).in("item_id", ids).in("level", [1, 2]).order("position").limit(5000);
      if (j.error) { if (!/item_jira_tree|42P01|PGRST205/.test(`${j.error.code ?? ""} ${j.error.message}`)) throw new Error(friendlyError(j.error)); }
      for (const r of (j.data ?? []) as { item_id: string; issue_key: string; parent_key: string; level: number; position: number; title: string; issue_type: string | null; status: string | null; status_category: string | null; assignee: string | null; html_url: string | null; jira_updated_at: string | null }[]) {
        (jira[r.item_id] ??= []).push({ key: r.issue_key, parentKey: r.parent_key, level: r.level === 2 ? 2 : 1, position: r.position, title: r.title, type: r.issue_type, status: r.status,
          category: r.status_category === "new" || r.status_category === "indeterminate" || r.status_category === "done" ? r.status_category : null, assignee: r.assignee, url: r.html_url, updatedAt: r.jira_updated_at });
      }
      const g = await this.client.from("item_issue_tree").select("item_id, repo_full_name, issue_number, parent_number, level, title, state, state_reason, assignees, created_by, updated_at")
        .eq("tenant_id", this.tenantId).in("item_id", ids).in("level", [1, 2]).order("issue_number").limit(5000);
      if (g.error) throw new Error(friendlyError(g.error));
      for (const r of (g.data ?? []) as { item_id: string; repo_full_name: string; issue_number: number; parent_number: number | null; level: number; title: string; state: string; state_reason: string | null; assignees: string[] | null; created_by: string; updated_at: string }[]) {
        (github[r.item_id] ??= []).push({ repo: r.repo_full_name, number: r.issue_number, parentNumber: r.parent_number, level: r.level === 2 ? 2 : 1, title: r.title, state: r.state === "closed" ? "closed" : "open", stateReason: r.state_reason, assignees: r.assignees ?? [],
          createdBy: r.created_by === "app" || r.created_by === "claude" ? r.created_by : "engineer", updatedAt: r.updated_at });
      }
    }
    return { jira, github };
  }

  /** No tree was written for this initiative (the full read failed or has not run): show the children already held as light issue records. Never throws: the tab still works. */
  private async loadJiraTreeFromList(itemId: string): Promise<JiraTreeRow[]> {
    try {
      const { data: link } = await this.client.from("item_jira_links").select("issue_key, connection_id, site_id").eq("tenant_id", this.tenantId).eq("item_id", itemId).maybeSingle();
      const l = link as { issue_key: string; connection_id: string; site_id: string } | null;
      if (!l) return [];
      const cols = "issue_key, parent_key, title, issue_type, status, status_category, html_url, jira_updated_at";
      const { data: kids } = await this.client.from("jira_issues").select(cols).eq("tenant_id", this.tenantId).eq("connection_id", l.connection_id).eq("site_id", l.site_id).eq("parent_key", l.issue_key).limit(500);
      const first = (kids ?? []) as LightIssue[];
      if (first.length === 0) return [];
      const { data: subs } = await this.client.from("jira_issues").select(cols).eq("tenant_id", this.tenantId).eq("connection_id", l.connection_id).eq("site_id", l.site_id).in("parent_key", first.map((k) => k.issue_key)).limit(500);
      return lightTree(l.issue_key, [...first, ...((subs ?? []) as LightIssue[])]);
    } catch {
      return [];
    }
  }

  async setLinkMode(itemId: string, mode: "push" | "follow", tracker: "github" | "jira" = "github"): Promise<{ ok: true; before: "push" | "follow" } | { ok: false; error: string }> {
    const { data, error } = await this.client.rpc(tracker === "jira" ? "item_set_jira_link_mode" : "item_set_link_mode", { p_item: itemId, p_mode: mode });
    if (error) return { ok: false, error: friendlyError(error) };
    return { ok: true, before: data === "push" ? "push" : "follow" };
  }

  async completeBreakdown(itemId: string): Promise<{ ok: true; values: Record<string, unknown> } | { ok: false; error: string }> {
    const { error } = await this.client.rpc("item_complete_breakdown", { p_item: itemId });
    if (error) return { ok: false, error: friendlyError(error) };
    const { data, error: e2 } = await this.client.from("items").select("breakdown_status, breakdown_route, planned_scope, scope_added").eq("tenant_id", this.tenantId).eq("id", itemId).single();
    if (e2) return { ok: false, error: friendlyError(e2) };
    return { ok: true, values: data as Record<string, unknown> };
  }
}
