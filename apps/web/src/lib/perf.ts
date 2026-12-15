/**
 * Load-time tracking (docs/decisions/2026-12-15-load-time-tracking.md).
 *
 * What is measured, per screen change: the click to the new address (server render and transfer), the data load in the browser
 * with one timing per request, and the click to a usable screen. Only screen names, step names and durations are recorded:
 * no account, person, item or document is ever part of a record, and nothing is counted per person (rule 8).
 */

export type PerfEntry = {
  /** The screen the person opened: portfolio, cards, gantt, reports. */
  screen: string;
  /** Click on a link to the new address committing: the server render and its transfer. null when the screen was not opened from a link (first load, reload, back). */
  navMs: number | null;
  /** Mount to data ready: everything the browser fetched for the screen. */
  dataMs: number;
  /** Click (or the start of the load) to a usable screen: what the person feels. */
  totalMs: number;
  /** Duration of each request of the data load, by step name. */
  steps: Record<string, number>;
  items: number;
};

export const PERF_STEP_NAMES = ["items", "computed", "tags", "attachments", "relations", "teams", "item_teams", "directory", "members", "github_links", "jira_links", "jira_epics", "projects", "crowd"] as const;
export const PERF_SCREENS = ["portfolio", "cards", "gantt", "reports", "other"] as const;
const MAX_MS = 10 * 60 * 1000;

let clickAt: number | null = null; // performance.now() of the last click on an internal link
let committedAt: number | null = null; // performance.now() when the new address was committed
let steps: Record<string, number> = {};
const entries: PerfEntry[] = [];
const listeners = new Set<() => void>();

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const round = (n: number) => Math.max(0, Math.round(n));

/** A link was clicked: the clock for "what the person feels" starts. */
export function perfLinkClicked(): void { clickAt = now(); committedAt = null; }
/** The address changed (the server answered and the router committed the page). */
export function perfNavCommitted(): void { if (clickAt !== null && committedAt === null) committedAt = now(); }

/** Times one request of a data load under a step name; the request's own result and errors pass through unchanged. */
export function perfStep<T>(name: string, run: PromiseLike<T>): Promise<T> {
  const t0 = now();
  const done = () => { steps[name] = round(now() - t0); };
  return Promise.resolve(run).then((v) => { done(); return v; }, (e) => { done(); throw e; });
}

/** The data load of a screen starts: clears the steps of the previous one. */
export function perfLoadStart(): number { steps = {}; return now(); }

/** The screen is usable. Records one entry and tells the readout. */
export function perfLoadReady(screen: string, loadStartedAt: number, items: number): PerfEntry {
  const t = now();
  const fromLink = clickAt !== null && t - clickAt < MAX_MS;
  const entry: PerfEntry = {
    screen: (PERF_SCREENS as readonly string[]).includes(screen) ? screen : "other",
    navMs: fromLink && committedAt !== null ? round(committedAt - clickAt!) : null,
    dataMs: round(t - loadStartedAt),
    totalMs: round(t - (fromLink ? clickAt! : loadStartedAt)),
    steps: { ...steps },
    items,
  };
  clickAt = null; committedAt = null; steps = {};
  entries.push(entry);
  if (entries.length > 30) entries.shift();
  try { if (typeof performance !== "undefined") performance.measure(`pv:${entry.screen}`, { start: now() - entry.totalMs, duration: entry.totalMs }); } catch { /* the browser may not support it */ }
  for (const l of listeners) l();
  return entry;
}

export const perfEntries = (): readonly PerfEntry[] => entries;
export function perfSubscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** The slowest request of a load, for the readout. */
export function slowestStep(e: PerfEntry): [string, number] | null {
  const all = Object.entries(e.steps);
  return all.length ? all.reduce((a, b) => (b[1] > a[1] ? b : a)) : null;
}

/** Accepts only what this module records: known names, finite numbers in a sane range. Anything else is dropped, never logged. */
export function sanitizePerfEntry(raw: unknown): PerfEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const ms = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_MS ? Math.round(v) : null);
  const screen = typeof r.screen === "string" && (PERF_SCREENS as readonly string[]).includes(r.screen) ? r.screen : null;
  const dataMs = ms(r.dataMs), totalMs = ms(r.totalMs);
  if (!screen || dataMs === null || totalMs === null) return null;
  const outSteps: Record<string, number> = {};
  if (r.steps && typeof r.steps === "object") for (const [k, v] of Object.entries(r.steps as Record<string, unknown>)) { const m = ms(v); if ((PERF_STEP_NAMES as readonly string[]).includes(k) && m !== null) outSteps[k] = m; }
  const items = typeof r.items === "number" && Number.isFinite(r.items) && r.items >= 0 && r.items <= 1_000_000 ? Math.round(r.items) : 0;
  return { screen, navMs: r.navMs === null || r.navMs === undefined ? null : ms(r.navMs), dataMs, totalMs, steps: outSteps, items };
}

/** Sends one record to the server log (a structured line, no storage). Silent when the browser cannot. */
export function sendPerfEntry(e: PerfEntry): void {
  try {
    const body = JSON.stringify(e);
    if (typeof navigator !== "undefined" && "sendBeacon" in navigator) navigator.sendBeacon("/api/perf", new Blob([body], { type: "application/json" }));
  } catch { /* measuring never gets in the way */ }
}
