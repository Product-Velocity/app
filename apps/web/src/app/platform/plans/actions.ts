"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/session";
import { FEATURES } from "@/lib/entitlements";
import { cellArgs, changedCells, endOfDayUtc, exceptionField, planKeyFromName, CELL_STATES, type CellState, type EntRow } from "@/lib/plan-matrix";

// Platform console, Plans (issue #790). Platform admins only (the database functions check it too); every change is written to the configuration log.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const done = (path: string, code: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${code}`);

type PlanRow = { id: string; key: string; name: string };

/** Saves the matrix: only the cells that differ from what is stored are written. A cell keeps the limit it already has. */
export async function savePlanMatrix(form: FormData): Promise<void> {
  const { supabase } = await requirePlatformAdmin("/platform/plans");
  const { data: plans } = await supabase.rpc("platform_plans");
  const ids = ((plans ?? []) as PlanRow[]).map((p) => p.id);
  const current: Record<string, Record<string, EntRow | undefined>> = {};
  for (const id of ids) {
    const { data } = await supabase.rpc("platform_plan_entitlements", { p_plan: id });
    current[id] = Object.fromEntries(((data ?? []) as EntRow[]).map((r) => [r.feature, r]));
  }
  const changes = changedCells(current, form, ids);
  for (const c of changes) {
    const a = cellArgs(c.state);
    const { error } = await supabase.rpc("platform_set_plan_entitlement", { p_plan: c.planId, p_feature: c.feature, p_enabled: a.enabled, p_limit: current[c.planId]?.[c.feature]?.limit_value ?? null, p_mode: a.mode });
    if (error) done("/platform/plans", "failed");
  }
  revalidatePath("/platform/plans");
  done("/platform/plans", changes.length === 0 ? "nothing-changed" : "matrix-saved");
}

export async function createPlan(form: FormData): Promise<void> {
  const { supabase } = await requirePlatformAdmin("/platform/plans");
  const name = String(form.get("name") ?? "").trim();
  const key = planKeyFromName(name);
  if (!key || name.length > 40) done("/platform/plans", "bad-plan-name");
  const { error } = await supabase.rpc("platform_create_plan", { p_key: key, p_name: name });
  if (error) done("/platform/plans", error.code === "23505" ? "plan-exists" : "failed");
  revalidatePath("/platform/plans");
  done("/platform/plans", "plan-created");
}

export async function renamePlan(form: FormData): Promise<void> {
  const { supabase } = await requirePlatformAdmin("/platform/plans");
  const plan = String(form.get("plan") ?? "");
  const name = String(form.get("name") ?? "").trim();
  if (!UUID.test(plan) || name.length < 1 || name.length > 40) done("/platform/plans", "bad-plan-name");
  const { error } = await supabase.rpc("platform_rename_plan", { p_plan: plan, p_name: name });
  if (error) done("/platform/plans", error.code === "23505" ? "plan-exists" : "failed");
  revalidatePath("/platform/plans");
  done("/platform/plans", "plan-renamed");
}

export async function retirePlan(form: FormData): Promise<void> {
  const { supabase } = await requirePlatformAdmin("/platform/plans");
  const plan = String(form.get("plan") ?? "");
  const retire = form.get("retire") === "1";
  if (!UUID.test(plan)) done("/platform/plans", "failed");
  const { error } = await supabase.rpc("platform_retire_plan", { p_plan: plan, p_retired: retire });
  if (error) done("/platform/plans", error.code === "22023" ? "trial-fixed" : "failed");
  revalidatePath("/platform/plans");
  done("/platform/plans", retire ? "plan-retired" : "plan-restored");
}

type ExRow = { feature: string; enabled: boolean; mode: string; expires_at: string | null; note: string | null };
const stateOf = (r: Pick<ExRow, "enabled" | "mode">): CellState => (r.enabled ? "on" : r.mode === "hard" ? "off_blocked" : "off_tracked");

/** Saves one account's exceptions: "Follow the plan" removes one, anything else sets it (with an optional end date and note). Only what changed is written. */
export async function saveAccountExceptions(form: FormData): Promise<void> {
  const tenant = String(form.get("tenant") ?? "");
  const path = `/platform/plans/accounts/${tenant}`;
  const { supabase } = await requirePlatformAdmin("/platform/plans");
  if (!UUID.test(tenant)) done("/platform/plans", "failed");
  const { data } = await supabase.rpc("platform_account_entitlements", { p_tenant: tenant });
  const existing = new Map(((data ?? []) as ExRow[]).map((r) => [r.feature, r]));
  let changed = 0;
  for (const feature of FEATURES) {
    const choice = String(form.get(exceptionField("choice", feature)) ?? "plan");
    const note = String(form.get(exceptionField("note", feature)) ?? "").trim().slice(0, 300) || null;
    const endsRaw = String(form.get(exceptionField("ends", feature)) ?? "").trim();
    const ends = endOfDayUtc(endsRaw);
    if (endsRaw && !ends) done(path, "bad-date");
    const was = existing.get(feature);
    if (choice === "plan") {
      if (was) { const { error } = await supabase.rpc("platform_clear_account_entitlement", { p_tenant: tenant, p_feature: feature }); if (error) done(path, "failed"); changed++; }
      continue;
    }
    if (!(CELL_STATES as readonly string[]).includes(choice)) continue;
    const a = cellArgs(choice as CellState);
    const same = was && stateOf(was) === choice && (was.note ?? null) === note && (was.expires_at ? was.expires_at.slice(0, 10) : "") === (ends ? ends.slice(0, 10) : "");
    if (same) continue;
    const { error } = await supabase.rpc("platform_set_account_entitlement", { p_tenant: tenant, p_feature: feature, p_enabled: a.enabled, p_limit: null, p_mode: a.mode, p_expires_at: ends, p_note: note });
    if (error) done(path, error.code === "22023" ? "bad-date" : "failed");
    changed++;
  }
  revalidatePath(path);
  done(path, changed === 0 ? "nothing-changed" : "exceptions-saved");
}
