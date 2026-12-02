import { FEATURES, type Feature } from "@/lib/entitlements";

// Platform console, Plans (issue #790): how a plan's setting for a feature is shown and written. Pure, so the rules are tested without a screen.
//   On              enabled, nothing blocked (also what a feature nobody set means)
//   Off, tracked    switched off in the plan but nothing is blocked: the pilot setting, to see what would be hit
//   Off, blocked    switched off and the feature is refused (hard)
// "soft" (an upgrade note) is stored by the database but not offered until a screen shows the note.

export type CellState = "on" | "off_tracked" | "off_blocked";
export const CELL_STATES: readonly CellState[] = ["on", "off_tracked", "off_blocked"];
export const CELL_LABEL: Record<CellState, string> = { on: "On", off_tracked: "Off, tracked only", off_blocked: "Off, blocked" };

export const FEATURE_LABEL: Record<Feature, string> = {
  branding: "Company brand: identity, detection and templates",
  branding_app: "Brand in the Product Velocity interface",
  branding_voting: "Brand on voting screens and emails",
};
export const FEATURE_ORDER: readonly Feature[] = FEATURES;

export type EntRow = { feature: string; enabled: boolean; limit_value: number | null; mode: string };

export function cellFromRow(row: EntRow | undefined): CellState {
  if (!row || row.enabled) return "on";
  return row.mode === "hard" ? "off_blocked" : "off_tracked";
}

export function cellArgs(state: CellState): { enabled: boolean; mode: "track" | "hard" } {
  return state === "on" ? { enabled: true, mode: "track" } : { enabled: false, mode: state === "off_blocked" ? "hard" : "track" };
}

export const cellField = (planId: string, feature: string) => `cell__${planId}__${feature}`;

export type CellChange = { planId: string; feature: Feature; state: CellState };

/** The cells a submitted form changes, against what is stored. A value that is not a known state, or a feature that is not known, is ignored. */
export function changedCells(current: Record<string, Record<string, EntRow | undefined>>, form: { get(name: string): FormDataEntryValue | null }, planIds: string[]): CellChange[] {
  const out: CellChange[] = [];
  for (const planId of planIds) {
    for (const feature of FEATURES) {
      const raw = String(form.get(cellField(planId, feature)) ?? "");
      if (!(CELL_STATES as readonly string[]).includes(raw)) continue;
      const state = raw as CellState;
      if (state !== cellFromRow(current[planId]?.[feature])) out.push({ planId, feature, state });
    }
  }
  return out;
}

// A per-account exception: follow the plan, or one of the three states, with an optional end date and note.
export type ExceptionChoice = "plan" | CellState;
export const EXCEPTION_LABEL: Record<ExceptionChoice, string> = { plan: "Follow the plan", ...CELL_LABEL };
export const exceptionField = (kind: "choice" | "ends" | "note", feature: string) => `ex_${kind}__${feature}`;

/** A plan's key from its name: lowercase letters, digits and underscores, starting with a letter, at most 40 characters ("Design Partner" becomes design_partner). Empty when the name has none. */
export function planKeyFromName(name: string): string {
  const k = name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40).replace(/_+$/, "");
  return /^[a-z]/.test(k) && k.length >= 2 ? k : "";
}

/** The end date of an exception from a date field (YYYY-MM-DD): the end of that day, UTC. Empty or invalid means no end. */
export function endOfDayUtc(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T23:59:59Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
