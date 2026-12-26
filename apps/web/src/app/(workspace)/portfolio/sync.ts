"use server";

import { requireWorkspace } from "@/lib/session";
import type { SyncChoice, SyncConfirmResult, SyncPreviewResult } from "@/lib/github/push-types";
import { routeSync, type BoardResult, type KnownItem, type TrackerId, type TrackerOf } from "@/lib/tracker/sync-router";
import { checkGithubBoard, confirmGithubSync, startGithubSync } from "./github-push";
import { checkJiraBoard, confirmJiraSync, startJiraSync } from "./jira-sync";

// The one entry point of the Sync dialog. It routes each initiative to the sync engine of its project's tracker (see lib/tracker/sync-router).
// GitHub's engine is unchanged. Jira's is the read half only (Received; sending to Jira is not built yet).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The tracker of each initiative's project, read as the signed-in person (tenant-scoped by row-level security). */
const trackerOf: TrackerOf = async (ids) => {
  const out = new Map<string, TrackerId | null>();
  if (!ids.every((i) => typeof i === "string" && UUID.test(i))) return out;
  const ctx = await requireWorkspace("/portfolio");
  const { data: items } = await ctx.supabase.from("items").select("id, home_project_id").eq("tenant_id", ctx.active.tenantId).in("id", ids);
  const projectIds = [...new Set(((items ?? []) as { home_project_id: string | null }[]).map((i) => i.home_project_id).filter((p): p is string => !!p))];
  const { data: projects } = projectIds.length ? await ctx.supabase.from("projects").select("id, tracker").eq("tenant_id", ctx.active.tenantId).in("id", projectIds) : { data: [] };
  const tracker = new Map(((projects ?? []) as { id: string; tracker: TrackerId | null }[]).map((p) => [p.id, p.tracker]));
  for (const i of (items ?? []) as { id: string; home_project_id: string | null }[]) out.set(i.id, tracker.get(i.home_project_id ?? "") ?? null);
  return out;
};

const router = () => routeSync({ github: { start: startGithubSync, board: checkGithubBoard, confirm: confirmGithubSync }, jira: { start: (ids) => startJiraSync(ids), board: () => checkJiraBoard(), confirm: confirmJiraSync } }, trackerOf);

export async function startSync(ids: string[], opts?: { board?: boolean }): Promise<SyncPreviewResult> { return router().start(ids, opts); }
export async function checkBoard(ids: string[]): Promise<BoardResult> { return router().board(ids); }
export async function confirmSync(ids: string[], choices: SyncChoice[]): Promise<SyncConfirmResult> { return router().confirm(ids, choices); }

/** Which trackers the selected initiatives belong to (a project without a tracker counts as GitHub, as the sync does). Decides which "new items" steps the Sync dialog shows. */
export async function syncTrackers(ids: string[]): Promise<TrackerId[]> {
  const of = await trackerOf(ids);
  return [...new Set(ids.map((id) => of.get(id) ?? "github"))];
}

/**
 * What Product Velocity already knows about the chosen initiatives, so the Sync screen can list them at once and check the ones edited here
 * first. Read as the signed-in person (tenant-scoped by row-level security). It only decides the order: every initiative is still checked,
 * because a text edited in the tracker is only seen by reading the tracker.
 */
export async function listSync(ids: string[]): Promise<KnownItem[]> {
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((i) => typeof i === "string" && UUID.test(i))) return [];
  const ctx = await requireWorkspace("/portfolio");
  const tenant = ctx.active.tenantId;
  const [items, github, jira] = await Promise.all([
    ctx.supabase.from("items").select("id, item_code, initiative_name, updated_at").eq("tenant_id", tenant).is("deleted_at", null).in("id", ids),
    ctx.supabase.from("item_github_links").select("item_id, last_pushed_at").eq("tenant_id", tenant).in("item_id", ids),
    ctx.supabase.from("item_jira_links").select("item_id, sync_checked_at").eq("tenant_id", tenant).in("item_id", ids),
  ]);
  const sent = new Map<string, string | null>([
    ...((github.data ?? []) as { item_id: string; last_pushed_at: string | null }[]).map((l) => [l.item_id, l.last_pushed_at] as const),
    ...((jira.data ?? []) as { item_id: string; sync_checked_at: string | null }[]).map((l) => [l.item_id, l.sync_checked_at] as const),
  ]);
  return ((items.data ?? []) as { id: string; item_code: string; initiative_name: string; updated_at: string }[]).map((i) => {
    const at = sent.get(i.id);
    return { id: i.id, code: i.item_code, name: i.initiative_name, changed: !at || Date.parse(i.updated_at) > Date.parse(at) };
  });
}
