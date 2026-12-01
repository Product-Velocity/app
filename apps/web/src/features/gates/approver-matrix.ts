import { GATE_IDS, type GateId } from "@pv/domain";
import type { Approvers, Decider } from "./gate-source";

// Settings, Workspace: the gate-approver matrix (issue #777). Pure helpers, so the rules are tested without a screen.

/** Admins and people with the Approver permission may decide every gate; they are not in the matrix. Service accounts never decide (rule 3). */
export function splitDeciders(all: Decider[]): { always: { admins: Decider[]; approvers: Decider[] }; matrix: Decider[] } {
  const people = all.filter((d) => !d.is_service_account);
  const admins = people.filter((p) => p.role === "admin");
  const approvers = people.filter((p) => p.role !== "admin" && p.is_approver);
  return { always: { admins, approvers }, matrix: people.filter((p) => p.role !== "admin" && !p.is_approver) };
}

/** "Always allowed on every gate: 2 admins, 1 approver", or null when nobody is. */
export function alwaysNote(always: { admins: Decider[]; approvers: Decider[] }): string | null {
  const parts: string[] = [];
  const a = always.admins.length, p = always.approvers.length;
  if (a > 0) parts.push(`${a} ${a === 1 ? "admin" : "admins"}`);
  if (p > 0) parts.push(`${p} ${p === 1 ? "approver" : "approvers"}`);
  return parts.length > 0 ? `Always allowed on every gate: ${parts.join(", ")}.` : null;
}

/** The gates whose list differs from what was loaded, so one Save writes only what changed. */
export function changedGates(loaded: Approvers, current: Approvers): GateId[] {
  return GATE_IDS.filter((g) => {
    const a = new Set(loaded[g]), b = new Set(current[g]);
    return a.size !== b.size || [...a].some((x) => !b.has(x));
  });
}
