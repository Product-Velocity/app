import { quarterFromToday } from "./quarters";
import { BAR_DIMS, UNSET, type ReportDim, type ReportState } from "./reports";

/**
 * The one-click filters of the Reports filter panel (same panel as the grid, Gantt and Cards, with more choices because a report is read by
 * more audiences). Each one is a value (or a few) on a report dimension, so it lands in the same filter state as the pickers, the address
 * and the printed header: a quick filter on and the same value picked by hand are one and the same filter. "This quarter" and "next quarter"
 * are read against the day it is today.
 */
export type ReportQuickCtx = { /** The signed-in member's id, for "My initiatives". Null when unknown (the filter is then unavailable). */ me: string | null; today: Date };
export type ReportQuickGroup = "When" | "Who" | "Stage" | "Status and health" | "Priority";
export type ReportQuickFilter = { id: string; group: ReportQuickGroup; label: string; hint: string; dim: ReportDim; values: (ctx: ReportQuickCtx) => string[] };

export const REPORT_QUICK_FILTERS: readonly ReportQuickFilter[] = [
  { id: "this-quarter", group: "When", label: "This quarter", hint: "Planned Quarter is the quarter we are in today", dim: "quarter", values: ({ today }) => [quarterFromToday(today, 0)] },
  { id: "next-quarter", group: "When", label: "Next quarter", hint: "Planned Quarter is the quarter after this one", dim: "quarter", values: ({ today }) => [quarterFromToday(today, 1)] },
  { id: "unscheduled", group: "When", label: "Unscheduled", hint: "No Planned Quarter yet", dim: "quarter", values: () => [UNSET] },
  { id: "mine", group: "Who", label: "My initiatives", hint: "I am the Product Manager", dim: "product_manager", values: ({ me }) => (me ? [me] : []) },
  { id: "no-pm", group: "Who", label: "No Product Manager", hint: "Nobody is the Product Manager yet", dim: "product_manager", values: () => [UNSET] },
  { id: "phase-plan", group: "Stage", label: "Discover and Define", hint: "Initiative Phase is Discover or Define", dim: "initiative_phase", values: () => ["Discover", "Define"] },
  { id: "phase-build", group: "Stage", label: "Build and Test", hint: "Initiative Phase is Build or Test", dim: "initiative_phase", values: () => ["Build", "Test"] },
  { id: "phase-launch", group: "Stage", label: "Experiment and Roll-out", hint: "Initiative Phase is Experiment or Roll-out", dim: "initiative_phase", values: () => ["Experiment", "Roll-out"] },
  { id: "active", group: "Status and health", label: "Active", hint: "Initiative Status is Active", dim: "initiative_status", values: () => ["Active"] },
  { id: "on-hold", group: "Status and health", label: "On hold", hint: "Initiative Status is On hold", dim: "initiative_status", values: () => ["On hold"] },
  { id: "attention", group: "Status and health", label: "Needs attention", hint: "Health is At Risk, Delayed or Blocked", dim: "health", values: () => ["At Risk", "Delayed", "Blocked"] },
  { id: "on-track", group: "Status and health", label: "On Track", hint: "Health is On Track", dim: "health", values: () => ["On Track"] },
  { id: "high-impact", group: "Priority", label: "High impact", hint: "MoSCoW is Must", dim: "moscow", values: () => ["Must"] },
];

/** Is this quick filter on: are all its values picked on its dimension? Unavailable ones (no values) are never on. */
export function reportQuickOn(state: ReportState, q: ReportQuickFilter, ctx: ReportQuickCtx): boolean {
  const values = q.values(ctx);
  const picked = state.filters[q.dim] ?? [];
  return values.length > 0 && values.every((v) => picked.includes(v));
}

/** Turns a quick filter on (adds its values to the dimension) or off (removes them). Other values and other dimensions are untouched. */
export function toggleReportQuick(state: ReportState, q: ReportQuickFilter, ctx: ReportQuickCtx): ReportState {
  const values = q.values(ctx);
  if (values.length === 0) return state;
  const picked = state.filters[q.dim] ?? [];
  const next = reportQuickOn(state, q, ctx) ? picked.filter((v) => !values.includes(v)) : [...picked, ...values.filter((v) => !picked.includes(v))];
  const filters = { ...state.filters };
  if (next.length > 0) filters[q.dim] = next; else delete filters[q.dim];
  return { ...state, filters };
}

/** How many filters are on: a dimension with picks counts once, and so does each pill from clicking a chart. */
export const reportFilterCount = (state: ReportState, dims: readonly ReportDim[]): number => dims.filter((d) => (state.filters[d]?.length ?? 0) > 0).length + state.drill.length;

/** Every dimension the filter panel can hold: the pickers of the panel, plus Health and MoSCoW, which the quick filters reach. */
export const REPORT_FILTER_DIMS: readonly ReportDim[] = [...BAR_DIMS, "health", "moscow"];
