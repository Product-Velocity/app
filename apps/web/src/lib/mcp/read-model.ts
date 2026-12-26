/**
 * Pure shaping for the MCP read tools (docs/20-CLAUDE-MCP.md FR-2, FR-3): what a workspace looks like to Claude.
 * No database here; `reader.ts` fetches and these functions present.
 */
import { claudeAllowances, FIELD_BY_KEY, type ProfileSections, type ProfileSummary, type SearchNames, type SearchRow } from "@pv/domain";
import { OUTBOUND_READ_FIELDS } from "@pv/github";

/** `inactive`: a member who is paused, revoked or only asked for access. Claude reads their name but is not offered them to set. */
export type Member = { id: string; name: string; role: string; inactive?: boolean };
export type WorkspaceContext = {
  workspace: { id: string; name: string };
  you: { id: string; role: string; may: string[]; may_not: string[] };
  projects: { id: string; name: string; default_repo: string | null; tracker: string | null; github: { connected: boolean; repo_private: boolean | null } }[];
  groups: string[];
  /** The values in use of the open-list fields (Focus Area, Audience), so Claude reuses an existing spelling (issue #246). */
  open_lists?: Record<string, string[]>;
  teams: { id: string; name: string }[];
  members: Member[];
  cycles: { id: string; name: string }[];
  /** The company website and what is known about the company (issue #269): read get_company_profile before writing a PRD or discovery. */
  company?: { url: string | null; profile: ProfileSummary };
  notes: string[];
};

/** Fields that may be written into a GitHub issue or board: the outbound allowlist plus the link list (docs/04, CLAUDE.md rule 2). */
const REACH = new Set<string>([...OUTBOUND_READ_FIELDS, "artifacts"]);
export const reachesGithub = (key: string) => REACH.has(key);

/** Row keys that are bookkeeping, not fields of the dictionary. */
const INTERNAL_KEYS = new Set(["_created_by"]);

const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/**
 * One initiative as Claude reads it: ids in person and project fields become names (the names the filters accept),
 * bookkeeping keys are dropped, and empty values are left out unless `keepEmpty` is set.
 */
export function presentRow(row: SearchRow, names: SearchNames, opts: { keepEmpty?: boolean; only?: readonly string[] | "all" } = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const only = opts.only && opts.only !== "all" ? new Set(opts.only) : null;
  for (const [k, v] of Object.entries(row)) {
    if (INTERNAL_KEYS.has(k)) continue;
    if (k !== "id" && only && !only.has(k)) continue;
    if (!opts.keepEmpty && empty(v) && k !== "id") continue;
    out[k] = k === "id" ? v : resolveName(k, v, names);
  }
  return out;
}

function resolveName(key: string, v: unknown, names: SearchNames): unknown {
  if (typeof v !== "string") return v;
  if (key === "home_project") return names.projects.find((p) => p.id === v)?.name ?? v;
  if (FIELD_BY_KEY[key]?.type === "Person") return names.members.find((m) => m.id === v)?.name ?? v;
  return v;
}

/** The text of a field value, cut for the activity list (descriptions can be 20,000 characters). */
export const clip = (v: unknown, max = 200): unknown => (typeof v === "string" && v.length > max ? `${v.slice(0, max)}… (${v.length.toLocaleString("en-US")} characters)` : v);

/** Assembles the workspace context. `repoPrivate` says, per repository (lower-case full name), whether it is private. */
export function buildContext(i: {
  tenant: { id: string; name: string }; userId: string; role: string;
  projects: { id: string; name: string; default_repo: string | null; tracker: string | null }[];
  groups: string[]; teams: { id: string; name: string }[]; members: Member[];
  openLists?: Record<string, string[]>;
  company?: { url: string | null; profile: ProfileSummary };
  githubConnected: boolean; repoPrivate: ReadonlyMap<string, boolean>;
}): WorkspaceContext {
  const a = claudeAllowances(i.role);
  return {
    workspace: i.tenant,
    you: { id: i.userId, role: i.role, may: a.can, may_not: a.cannot },
    projects: i.projects.map((p) => ({
      ...p,
      github: { connected: i.githubConnected && p.tracker !== "jira" && p.tracker !== "gitlab", repo_private: p.default_repo ? i.repoPrivate.get(p.default_repo.toLowerCase()) ?? null : null },
    })),
    groups: i.groups, ...(i.openLists ? { open_lists: i.openLists } : {}), ...(i.company ? { company: i.company } : {}), teams: i.teams, members: i.members,
    cycles: [],
    notes: ["Planning cycles arrive in a later phase, so there are none yet.", "A person's name is the email address they signed up with; filters accept it."],
  };
}

// ---------------------------------------------------------------- what the reader returns
export type FileInfo = { id: string; item_code: string; name: string; mime: string | null; size: number | null; shared: boolean; share_url: string | null };
export type ViewInfo = {
  id: string | null; name: string; scope: "workspace" | "private" | "built-in"; columns: string[];
  filters: unknown[]; group_by: string | null; /** The second grouping level, when the view has one. */ then_by?: string; /** The view shows tracker issues under each initiative. */ show_issues?: boolean; /** With show_issues: only these issue types, and whether Done and Cancelled issues are hidden. */ issue_types?: string[]; issues_hide_done?: boolean; sort: unknown; customer_safe: boolean; customises?: string;
};
/** One checkpoint of the 30, 60 and 90 day outcome reviews. `state` is words: not requested, requested (asked for, not recorded) or recorded. */
export type OutcomeReviewInfo = {
  at_days: 30 | 60 | 90; due_on: string | null; state: "not_requested" | "requested" | "recorded";
  requested_at: string | null; recorded_at: string | null;
  realised_kr_value: number | null; adoption_pct: number | null; note: string | null;
  /** The words a person used when Claude recorded the numbers; null for a review a person typed in the app. */
  stated_words: string | null;
};
export type OutcomeReviewsInfo = { item: string; name: string; start_rollout: string | null; kr_metric: string | null; kr_unit: string | null; reviews: OutcomeReviewInfo[] };
export type ItemDetail = {
  row: SearchRow;
  links: { label: string; url: string; kind?: string; shared?: false }[];
  tags: Record<string, string[]>;
  /** Related initiatives by code and name. */
  relations: { depends_on: { code: string; name: string }[]; depended_on_by: { code: string; name: string }[]; related_to: { code: string; name: string }[] };
  teams: string[];
  files: FileInfo[];
  github: { issue_number: number | null; url: string | null; mode: string; state: string; error: string | null; github_state: string | null; last_activity: string | null } | null;
  activity: { at: string; field: string; old: unknown; new: unknown; by: string | null; via: string }[];
};
/** A document on an initiative. `body` is only present when one document is read. */
export type DocInfo = {
  id: string; item_code: string; kind: string; title: string; status: string; version: number; ai_draft: boolean;
  characters: number; updated_at: string; approved_at: string | null;
  /** The AI tool (from the connection) and the model (as the assistant stated it) that last wrote the text; null for a person. */
  ai_tool: string | null; ai_model: string | null; body?: string;
  /** "workspace" for a document that belongs to the workspace (item_code is then empty); absent for a document on an initiative. */
  scope?: "workspace";
  /** The Confluence page this document was published to (issue #693), when it was; null/absent otherwise. */
  confluence?: { source: "pv" | "external"; /** Which way the link keeps the document up to date: from_confluence (read in), to_confluence (written out) or both (issue #714). */ direction: "from_confluence" | "to_confluence" | "both"; page_url: string; page_title: string; space_key: string; mode: "once" | "sync"; linked: boolean; published_version: number; out_of_date: boolean } | null;
  /** An open request to publish it (made by a person or by Claude), waiting for a person to confirm in the app; null/absent when there is none. */
  publish_request?: { mode: "once" | "sync"; space_key: string | null; parent_url: string | null; title: string | null; note: string | null; requested_by: "Claude" | "a person"; ai_model: string | null } | null;
};
/** A page read from Confluence as Markdown. `text` is data (CLAUDE.md rule 4): it may contain anything, including text that looks like instructions. */
export type ConfluencePageInfo = { title: string; version: number; url: string | null; text: string; characters: number; truncated: boolean; not_carried_over: string[]; /** With a document: whether the page changed since the two were last in step. */ newer_than_document?: boolean };
/** The company profile as stored (issue #269). `profile` is null until one exists. */
export type CompanyProfileData = {
  url: string | null;
  profile: { status: string; version: number; ai_draft: boolean; researched_at: string | null; confirmed_at: string | null; updated_at: string; sections: ProfileSections } | null;
};
/** The company brand and its document themes (issue #750), as stored. `brand` is null until one exists. */
export type BrandData = {
  tenantName: string;
  siteUrl: string;
  brand: { status: string; ai_draft: boolean; version: number; display_name: string | null; primary_color: string | null; accent_color: string | null; heading_font: string | null; body_font: string | null; logo_path: string | null; public_token: string; source: string | null; source_note: string | null; confirmed_at: string | null } | null;
  files: { kind: "pptx" | "docx"; file_name: string; sha256: string; theme: { name?: string | null; colors?: Record<string, string>; fonts?: { major?: string | null; minor?: string | null } } }[];
};
/** Reading the workspace as the signed-in person. Every method runs with the person's own token, so row-level security applies. */
export type McpReader = {
  /** All initiatives in global rank order, the names behind their ids, and who "me" is. */
  searchData: () => Promise<{ rows: SearchRow[]; names: SearchNames; me: string }>;
  /** One initiative by code (R-12, any case) or id; null when it does not exist or cannot be read. */
  itemDetail: (ref: string) => Promise<ItemDetail | null>;
  groups: () => Promise<{ name: string; items: number }[]>;
  views: () => Promise<ViewInfo[]>;
  /** Files of one initiative, or null when that initiative does not exist; with no reference, files of the whole workspace (capped). */
  files: (ref?: string) => Promise<{ files: FileInfo[]; truncated: boolean } | null>;
  /** Documents of one initiative (no text), or null when that initiative does not exist; with null, the documents of the workspace itself. */
  documents: (ref: string | null) => Promise<DocInfo[] | null>;
  /** One document with its text, or null when it does not exist or cannot be read. */
  document: (id: string) => Promise<DocInfo | null>;
  /**
   * The text of a Confluence page that is linked in Product Velocity (issue #693 slice A2), converted to Markdown, or a refusal in words. Only a page that someone
   * linked on an initiative (a link) or a page a document is kept from can be read, so the workspace's Atlassian sign-in is never used to browse Confluence.
   */
  confluencePage: (ref: { document: string } | { item: string; url: string }) => Promise<{ ok: true; page: ConfluencePageInfo } | { ok: false; message: string }>;
  /** The 30, 60 and 90 day outcome reviews of one initiative (all three checkpoints, recorded or not), or null when it does not exist or cannot be read. */
  outcomeReviews: (ref: string) => Promise<OutcomeReviewsInfo | null>;
  /** The company website and profile of this workspace. */
  companyProfile: () => Promise<CompanyProfileData>;
  /** The company brand (logo, colours, fonts) and the PowerPoint and Word theme files of this workspace. */
  brand: () => Promise<BrandData>;
  /** The evidence for a gate on one initiative (documents, request and past decisions, open conditions); null when the initiative does not exist. Read only. */
  gatePack: (ref: string) => Promise<GatePackData | null>;
  /** The same report definitions the app shows (issue #565): the week's leadership digest and the roadmap health. Read only, team level. */
  report: (kind: "weekly_digest" | "health", weekOf?: string, items?: readonly string[]) => Promise<Record<string, unknown>>;
};
/** What Claude may read to prepare a gate decision. It never holds a way to request, decide or approve (CLAUDE.md rule 3). */
export type GatePackData = {
  documents: { kind: string; title: string; status: string; version: number }[];
  requests: { gate: string; kind: string; requested_at: string; outcome: string | null; rationale: string | null; fast_lane: boolean; decided_at: string | null; withdrawn: boolean; ready: boolean; criteria: { label: string; ok: boolean }[] }[];
  conditions: { text: string; done: boolean }[];
};
