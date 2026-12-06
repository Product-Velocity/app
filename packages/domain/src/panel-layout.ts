import { FIELD_BY_KEY, VISIBLE_FIELDS, type FieldDef } from "./registry";
import { panelField, type PanelKind } from "./panel";

/**
 * How the Overview tab of the item panel is laid out (issue #794): the fields people change most are pinned in a Quick edit block, the rest sit
 * in sections ordered for the phase the initiative is in. Pure logic, so the panel and the tests agree.
 */

/** The most fields a Quick edit block holds: four rows of two on a phone. */
export const QUICK_EDIT_MAX = 8;

const DEFAULT_QUICK = ["health", "initiative_status", "g2m_quarter", "g2m_date_est", "product_manager", "engineering_manager", "effort", "tags"];

/** Pinned by phase. A key that cannot be edited yet (a field that arrives in a later phase) is skipped and the default fills the place. */
const QUICK_BY_PHASE: Record<string, string[]> = {
  Discover: ["health", "initiative_status", "g2m_quarter", "product_manager", "effort", "confidence", "horizon", "moscow"],
  Define: ["health", "initiative_status", "g2m_quarter", "g2m_date_est", "product_manager", "engineering_manager", "effort", "confidence"],
  Build: DEFAULT_QUICK,
  Test: DEFAULT_QUICK,
  Experiment: ["health", "initiative_status", "g2m_quarter", "g2m_date_est", "product_manager", "audience", "target_scope", "tags"],
  "Roll-out": ["health", "initiative_status", "g2m_date_est", "g2m_date_actual", "audience", "rollout_pct", "live_scope", "product_manager"],
  Completed: ["health", "initiative_status", "g2m_date_actual", "outcome_status", "outcome_review_date", "learning", "product_manager", "tags"],
  Sunset: ["health", "initiative_status", "g2m_date_actual", "outcome_status", "outcome_review_date", "learning", "product_manager", "tags"],
};

/** The kinds a person can pin: a plain editor in a two-column grid (the long lists and the rank have their own places). */
const PINNABLE: ReadonlySet<PanelKind> = new Set(["text", "longtext", "number", "currency", "date", "select", "person", "boolean", "openlist", "tags", "group"]);

/** Whether a field can be pinned in Quick edit: it is editable now (not read-only, not arriving later) and a simple editor. */
export function isPinnable(key: string): boolean {
  const f = FIELD_BY_KEY[key];
  return !!f && PINNABLE.has(panelField(f).kind);
}

/** Every field a person may pin, in dictionary order. */
export function pinnableFields(): FieldDef[] {
  return VISIBLE_FIELDS.filter((f) => isPinnable(f.key));
}

/** The default Quick edit keys of a phase (an unknown phase gets the Build set). */
export function defaultQuickKeys(phase: string | null | undefined): string[] {
  return fill(QUICK_BY_PHASE[phase ?? ""] ?? DEFAULT_QUICK);
}

/** The keys to show: the person's own pins when they saved some, else the phase default. Unknown or not editable keys are dropped; at most QUICK_EDIT_MAX. Health is always pinned, first. */
export function quickEditKeys(phase: string | null | undefined, custom?: readonly string[] | null): string[] {
  if (custom) {
    const kept = unique(custom).filter(isPinnable).filter((k) => k !== "health");
    if (kept.length > 0) return ["health", ...kept].slice(0, QUICK_EDIT_MAX);
  }
  return defaultQuickKeys(phase);
}

const unique = (keys: readonly string[]) => [...new Set(keys)];
/** The phase list, then the default set for what is missing, so a set never comes up short because one of its fields is not editable yet. */
function fill(keys: readonly string[]): string[] {
  const out = unique(keys).filter(isPinnable);
  for (const k of DEFAULT_QUICK) if (out.length < QUICK_EDIT_MAX && !out.includes(k) && isPinnable(k)) out.push(k);
  return out.slice(0, QUICK_EDIT_MAX);
}

// ------------------------------------------------------------------ section order
const ORDER_DEFAULT = ["Delivery", "Why", "Who", "When", "What", "Decision", "Spec", "Alignment", "Planning", "Go-to-market", "Gates", "Outcomes", "Outcome reviews", "Efficiency", "Trust", "Flags & actions"];
const FIRST_BY_PHASE: Record<string, string[]> = {
  Discover: ["Why", "What", "Who", "When"],
  Define: ["Why", "What", "Who", "When", "Spec"],
  Build: ["What", "When", "Who", "Why", "Delivery"],
  Test: ["What", "When", "Who", "Why", "Delivery"],
  Experiment: ["Go-to-market", "Outcomes", "When", "Who"],
  "Roll-out": ["Go-to-market", "Outcomes", "Delivery", "When"],
  Completed: ["Outcomes", "Outcome reviews", "Efficiency", "Go-to-market"],
  Sunset: ["Outcomes", "Outcome reviews", "Efficiency", "Decision"],
};

/** The order of the groups for a phase: the ones that matter in it first, then the usual order. Groups the dictionary adds later go last. */
export function groupOrder(phase: string | null | undefined, groups: readonly string[]): string[] {
  const first = FIRST_BY_PHASE[phase ?? ""] ?? FIRST_BY_PHASE.Build!;
  const rank = (g: string) => { const i = first.indexOf(g); if (i >= 0) return i; const j = ORDER_DEFAULT.indexOf(g); return j >= 0 ? 100 + j : 1000; };
  return [...groups].sort((a, b) => rank(a) - rank(b));
}

// ------------------------------------------------------------------ filled counts
/** Whether a stored value counts as empty: nothing, a blank string, an empty list. */
export function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
}

/** Fields whose value lives on the row itself. The lists (tags, links, people, ...) are read apart, so they are never counted or hidden as empty. */
export function isRowValued(f: FieldDef): boolean {
  const k = panelField(f).kind;
  return k !== "tags" && k !== "links" && k !== "relations" && k !== "teams" && k !== "people" && k !== "skills" && k !== "files" && k !== "later";
}

/** How many of the fields that can be counted have a value. `of` is the number that can be counted. */
export function filledCount(fields: readonly FieldDef[], row: Record<string, unknown>): { filled: number; of: number } {
  let filled = 0, of = 0;
  for (const f of fields) {
    if (!isRowValued(f)) continue;
    of += 1;
    if (!isEmptyValue(row[f.key])) filled += 1;
  }
  return { filled, of };
}

// ------------------------------------------------------------------ activity filters and days
type Dated = { at: string; via: string; actorId: string | null };

/** The sources that appear in a list of events (UI, MCP, GitHub webhook, ...), in the order they first appear. The chips are made from what is there. */
export function activitySources(events: readonly Dated[]): string[] {
  return [...new Set(events.map((e) => e.via).filter(Boolean))];
}

/** Keeps the events from one source and/or one person. An empty filter keeps everything. `actorId` null means the system. */
export function filterActivity<T extends Dated>(events: readonly T[], f: { via?: string; actorId?: string | null | undefined }): T[] {
  return events.filter((e) => (!f.via || e.via === f.via) && (f.actorId === undefined || f.actorId === "" || e.actorId === (f.actorId === "system" ? null : f.actorId)));
}

/** Events grouped by calendar day (the reader's own), newest day first, each day keeping the order it came in. */
export function groupActivityByDay<T extends Dated>(events: readonly T[], now: Date): { key: string; label: string; events: T[] }[] {
  const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const out: { key: string; label: string; events: T[] }[] = [];
  for (const e of events) {
    const d = new Date(e.at);
    const key = dayKey(d);
    let g = out.find((x) => x.key === key);
    if (!g) {
      g = { key, label: key === today ? "Today" : key === yesterday ? "Yesterday" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }), events: [] };
      out.push(g);
    }
    g.events.push(e);
  }
  return out.sort((a, b) => (a.key < b.key ? 1 : -1));
}
