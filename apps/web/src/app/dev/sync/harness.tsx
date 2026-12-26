"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { GithubPushDialog } from "@/features/portfolio/github-push-dialog";
import { MemoryIncomingSource } from "@/features/incoming/memory-source";
import { GITHUB_TERMS, JIRA_TERMS, type IncomingIssue } from "@/features/incoming/types";
import type { NewItemsConfig } from "@/features/portfolio/new-items";
import type { SyncApi } from "@/lib/tracker/sync-router";
import type { PlanItem, ReceiveItem, RemovedApi, RemovedCard } from "@/lib/github/push-types";

const MANY = Array.from({ length: 12 }, (_, n) => `00000000-0000-4000-8000-${String(n + 1).padStart(12, "0")}`);
const IDS = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
const CODES = ["R-1", "R-2", "R-3"];
const card = (id: string, n: number): ReceiveItem => ({ id, code: CODES[n]!, name: `Initiative ${n + 1}`, status: "in_step", received: [], issueNumber: 100 + n, issueUrl: null });
const plan = (id: string, n: number): PlanItem => ({ id, code: CODES[n]!, name: `Initiative ${n + 1}`, project: "Platform", repo: "acme/app", action: "update", title: `${CODES[n]}: Initiative ${n + 1}`, labels: [], block: "", issueNumber: 100 + n, issueUrl: null });

/** Jira scenario: R-1 received a status change, R-2 is owned by Product Velocity with a name to send and a description changed in Jira, R-3 was not found. */
const jiraPreview = (ids: string[], withReady = false) => ({
  ok: true as const,
  account: "Acme Jira",
  send: ids.filter((id) => id === IDS[1]).map((id): PlanItem => ({ id, tracker: "jira", issueLabel: "PLAT-13", code: "R-2", name: "Initiative 2", project: "Platform", repo: "PLAT", action: "update", title: "Initiative 2", labels: ["product-velocity", "pv:moscow/must"], block: "Pay fast", issueNumber: null, issueUrl: "https://acme.example/browse/PLAT-13", notes: ["Start date not sent: this Jira site's Start date field is not mapped."], ...(withReady ? { ready: { text: "Move to To do", will: true } } : {}) })),
  received: ids.map((id, n): ReceiveItem => ({
    ...card(id, n), tracker: "jira", issueNumber: null, issueLabel: `PLAT-${12 + n}`, issueUrl: `https://acme.example/browse/PLAT-${12 + n}`,
    ...(n === 0 ? { readOnly: true, status: "received" as const, received: [{ label: "Build Status", from: "Not started", to: "In progress" }, { label: "Jira status", from: "To Do", to: "In Review" }] }
      : n === 1 ? { status: "conflict" as const, conflicts: [{ field: "description" as const, label: "Description", kind: "both" as const, pv: "Pay fast", github: "Pay quickly (edited in Jira)", ghHash: "h", defaultChoice: null }] }
      : { status: "missing" as const, message: "Jira did not return this issue (deleted, moved or not visible to the connection). Nothing was changed." }),
  })),
});

/** "Removed in Product Velocity" (Jira scenario): R-5 has one Done status, R-6 two (the person chooses; Jira refuses the first close), R-7 none (label only), R-8 cannot be read. */
const REMOVED: RemovedCard[] = [
  { id: "55555555-5555-4555-8555-555555555555", code: "R-5", name: "Old checkout", issueKey: "PLAT-20", issueUrl: "https://acme.example/browse/PLAT-20", state: "ready", jiraStatus: "In Progress", options: [{ id: "31", name: "Done", toStatusName: "Done" }], defaultTransitionId: "31" },
  { id: "66666666-6666-4666-8666-666666666666", code: "R-6", name: "Old loyalty", issueKey: "PLAT-21", issueUrl: "https://acme.example/browse/PLAT-21", state: "ready", jiraStatus: "To Do", options: [{ id: "31", name: "Done", toStatusName: "Done" }, { id: "41", name: "Won't do", toStatusName: "Won't do" }], defaultTransitionId: null },
  { id: "77777777-7777-4777-8777-777777777777", code: "R-7", name: "Old referral", issueKey: "PLAT-22", issueUrl: "https://acme.example/browse/PLAT-22", state: "ready", jiraStatus: "To Do", options: [], defaultTransitionId: null },
  { id: "99999999-9999-4999-8999-999999999999", code: "R-9", name: "Old rewards", adopted: true, issueKey: "PLAT-24", issueUrl: "https://acme.example/browse/PLAT-24", state: "ready", jiraStatus: "In Progress", options: [{ id: "31", name: "Done", toStatusName: "Done" }], defaultTransitionId: "31" },
  { id: "10101010-1010-4010-8010-101010101010", code: "R-10", name: "Old gift cards", adopted: true, issueKey: "PLAT-25", issueUrl: null, state: "gone", message: "Jira did not return this issue (deleted, moved or not visible to the connection). Nothing was changed.", options: [], defaultTransitionId: null },
  { id: "88888888-8888-4888-8888-888888888888", code: "R-8", name: "Old wallet", issueKey: "PLAT-23", issueUrl: null, state: "error", message: "Jira could not be read just now. Try again in a minute.", options: [], defaultTransitionId: null },
];
function fakeRemoved(scenario: string, onClose: (code: string, transition: string | null) => void): RemovedApi {
  const attempts = new Map<string, number>();
  return {
    list: async () => (scenario === "jira" ? { ok: true, items: REMOVED, more: 0 } : { ok: true, items: [], more: 0 }),
    close: async (id, transition) => {
      const c = REMOVED.find((x) => x.id === id)!;
      onClose(c.code, transition);
      await new Promise((r) => setTimeout(r, 300));
      const tries = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, tries);
      if (c.code === "R-6" && tries === 1) return { ok: true, result: { id, code: c.code, outcome: "error", issueLabel: c.issueKey, message: "The label pv:removed was added, but the issue was not closed. Jira refused it: resolution: Resolution is required" } };
      if (c.code === "R-10") return { ok: true, result: { id, code: c.code, outcome: "not_found", issueLabel: c.issueKey, message: "Jira no longer has this issue: there is nothing to close." } };
      if (c.code === "R-7") return { ok: true, result: { id, code: c.code, outcome: "labeled", issueLabel: c.issueKey, message: "No transition to a Done status exists in this issue's workflow, so only the label pv:removed was added. Close it in Jira." } };
      return { ok: true, result: { id, code: c.code, outcome: "closed", issueLabel: c.issueKey, issueUrl: c.issueUrl ?? undefined, message: `Moved to ${c.options.find((o) => o.id === transition)?.toStatusName ?? "Done"} and labelled pv:removed.` } };
    },
  };
}

/** "Removed in Product Velocity" (GitHub scenario `githubremoved`): R-5 is open, R-6 is closed already (label only), R-7 was adopted from GitHub (red warning, unticked; GitHub is limiting requests the first time), R-8 sits in a read-only repository, R-9 is gone. */
const GH_REMOVED: RemovedCard[] = [
  { tracker: "github", id: "55555555-5555-4555-8555-555555555555", code: "R-5", name: "Old checkout", issueKey: "acme/app#201", issueUrl: "https://github.com/acme/app/issues/201", state: "ready", trackerStatus: "open", options: [], defaultTransitionId: null },
  { tracker: "github", id: "66666666-6666-4666-8666-666666666666", code: "R-6", name: "Old loyalty", issueKey: "acme/app#202", issueUrl: "https://github.com/acme/app/issues/202", state: "ready", trackerStatus: "closed as completed", alreadyDone: true, options: [], defaultTransitionId: null },
  { tracker: "github", id: "77777777-7777-4777-8777-777777777777", code: "R-7", name: "Old referral", adopted: true, issueKey: "acme/app#203", issueUrl: "https://github.com/acme/app/issues/203", state: "ready", trackerStatus: "open", options: [], defaultTransitionId: null },
  { tracker: "github", id: "88888888-8888-4888-8888-888888888888", code: "R-8", name: "Old wallet", issueKey: "acme/ro#9", issueUrl: null, state: "error", message: "acme/ro is marked read-only in Settings > GitHub: the app never writes to it.", options: [], defaultTransitionId: null },
  { tracker: "github", id: "99999999-9999-4999-8999-999999999999", code: "R-9", name: "Old rewards", adopted: true, issueKey: "acme/app#205", issueUrl: null, state: "gone", message: "GitHub no longer has this issue (deleted, transferred or not visible to the app). Nothing was changed.", options: [], defaultTransitionId: null },
];
/** `githubstopped`: one initiative stopped at Gate B (S-1) and one in the Trash (R-5). */
const GH_STOPPED: RemovedCard[] = [
  { tracker: "github", id: "11111111-1111-4111-8111-111111111111", code: "S-1", name: "Loyalty rebuild", stopped: { gate: "B" }, issueKey: "acme/app#301", issueUrl: "https://github.com/acme/app/issues/301", state: "ready", trackerStatus: "open", options: [], defaultTransitionId: null },
  GH_REMOVED[0]!,
];
function fakeGithubRemoved(onClose: (code: string, transition: string | null) => void, list: RemovedCard[] = GH_REMOVED): RemovedApi {
  const attempts = new Map<string, number>();
  return {
    list: async () => ({ ok: true, items: list, more: 0 }),
    close: async (id, transition) => {
      const c = list.find((x) => x.id === id)!;
      onClose(c.code, transition);
      await new Promise((r) => setTimeout(r, 300));
      const tries = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, tries);
      if (c.code === "R-7" && tries === 1) return { ok: true, result: { id, code: c.code, outcome: "error", issueLabel: c.issueKey, message: "The label pv:removed was added, but the issue was not closed. GitHub is limiting requests right now. Try again in about 60 seconds." } };
      if (c.code === "R-9") return { ok: true, result: { id, code: c.code, outcome: "not_found", issueLabel: c.issueKey, message: "GitHub no longer has this issue (or it is not visible to the app): there is nothing to close." } };
      if (c.code === "R-6") return { ok: true, result: { id, code: c.code, outcome: "already_done", issueLabel: c.issueKey, message: "The issue was already closed (closed as completed). The label pv:removed was added." } };
      return { ok: true, result: { id, code: c.code, outcome: "closed", issueLabel: c.issueKey, issueUrl: c.issueUrl ?? undefined, message: "Closed as not planned and labelled pv:removed." } };
    },
  };
}

/**
 * Fake server calls for the dialog. Scenarios: `many` (12 initiatives, three batches; the last batch answers only after two seconds), `create` (R-1 and R-2 get a new issue, R-3 an update; the person picked R-1), `ok` (all three are written), `githubremoved` (as `ok`, with initiatives removed in Product Velocity), `fail` (R-2 fails the first time and works on Try again),
 * `stale` (GitHub changed for R-2: the dialog returns to the preview), `lost` (the connection drops while R-2 is written).
 */
function fakeApi(scenario: string, onCall: (code: string) => void, removed?: SyncApi["removed"]): SyncApi {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const attempts = new Map<string, number>();
  return {
    ...(removed ? { removed } : {}),
    ...(scenario === "many" || scenario === "slow" ? { list: async (ids: string[]) => ids.map((id, n) => ({ id, code: `R-${n + 1}`, name: `Initiative ${n + 1}`, changed: n === 11 })) } : {}),
    start: async (ids) => scenario === "many" ? (await wait(ids.includes(MANY[9]!) ? 2000 : 100), { ok: true, account: "acme", received: ids.map((id) => { const n = MANY.indexOf(id); return { ...card(IDS[0]!, 0), id, code: `R-${n + 1}`, name: `Initiative ${n + 1}`, issueNumber: 100 + n }; }), send: [] }) : scenario === "slow" ? new Promise<never>(() => undefined) : scenario === "readonly" ? { ok: true, account: "acme", received: ids.map((id) => ({ ...card(id, IDS.indexOf(id)), readOnly: true, message: "Read only: the listed epics were read, nothing was written to Jira." })), send: [] } : scenario === "jira" || scenario === "jiraready" ? jiraPreview(ids, scenario === "jiraready") : scenario === "githubready" ? { ok: true, account: "acme", received: ids.map((id) => card(id, IDS.indexOf(id))), send: ids.map((id) => { const n = IDS.indexOf(id); return { ...plan(id, n), ...(n === 0 ? { ready: { text: "Set Status to Ready", will: true } } : n === 1 ? { ready: { text: "The board's \"Status\" has no option \"Ready\": add Ready in GitHub, nothing was written for it.", will: false } } : {}) }; }) } : { ok: true, account: "acme", received: ids.map((id) => card(id, IDS.indexOf(id))), send: ids.map((id): PlanItem => { const n = IDS.indexOf(id); return scenario === "create" && n < 2 ? { ...plan(id, n), action: "create", issueNumber: null } : plan(id, n); }) },
    board: async () => ({ ok: true, lines: {}, failed: false }),
    confirm: async (ids) => {
      const id = ids[0]!;
      const n = IDS.indexOf(id);
      onCall(CODES[n]!);
      await wait(400);
      const tries = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, tries);
      if (scenario === "lost" && n === 1) throw new Error("network");
      if (scenario === "stale" && n === 1 && tries === 1) return { ok: false, error: "GitHub changed after you looked. Nothing was applied or sent for it.", stale: { account: "acme", received: [{ ...card(id, n), message: "Changed in GitHub just now." }], send: [plan(id, n)] } };
      if (scenario === "fail" && n === 1 && tries === 1) return { ok: true, results: [{ id, code: CODES[n]!, outcome: "error", message: "GitHub refused the update (rate limit)." }], taken: [] };
      if (scenario === "githubready" && n === 0) return { ok: true, results: [{ id, code: CODES[n]!, outcome: "updated", issueNumber: 100, wrote: ["Title", "Board Status: Ready"], message: "Status set to Ready on the board." }], taken: [] };
      if (scenario === "jiraready" && n === 1) return { ok: true, results: [{ id, code: CODES[n]!, outcome: "updated", issueLabel: "PLAT-13", issueUrl: "https://acme.example/browse/PLAT-13", wrote: ["Name", "Status: To do"], message: "Moved to To do." }], taken: [] };
      return { ok: true, results: [{ id, code: CODES[n]!, outcome: "updated", ...(scenario === "jira" || scenario === "jiraready" ? { wrote: ["Name", "Description", "Labels (3)"], issueLabel: "PLAT-13", issueUrl: "https://acme.example/browse/PLAT-13" } : { issueNumber: 100 + n }) }], taken: [] };
    },
  };
}

/**
 * The first step of Sync with in-memory issues: `new=1` has some, `new=0` has none, `new=err` has some and the read of GitHub fails,
 * `new=hang` has some and the read of GitHub never answers; no value leaves the step out.
 */
function fakeNewItems(which: string | undefined, onRefresh: () => void): NewItemsConfig | undefined {
  if (which !== "0" && which !== "1" && which !== "err" && which !== "hang" && which !== "jira" && which !== "jira0" && which !== "many") return undefined;
  const jira = which === "jira" || which === "jira0";
  const source = new MemoryIncomingSource(which === "0" || which === "jira0" ? [] : jira ? JIRA_SAMPLE : which === "many" ? MANY_ISSUES : undefined);
  return {
    tracker: jira ? "jira" : "github", name: jira ? "Jira" : "GitHub", terms: jira ? JIRA_TERMS : GITHUB_TERMS,
    source,
    refresh: async () => { onRefresh(); if (which === "err") throw new Error("GitHub could not be read"); if (which === "hang") await new Promise(() => undefined); },
    epics: async () => ({ rows: [], initiatives: [], projects: [], lastRead: null }),
    projects: async () => [{ id: "p1", name: "Platform" }, { id: "p2", name: "Marketplace" }],
    canEdit: true,
    canAdmin: true,
  };
}

/** A first sync: more new issues than the screen keeps folded away. */
const MANY_ISSUES: IncomingIssue[] = Array.from({ length: 30 }, (_, n) => ({ id: `m${n}`, repo: "acme/app", number: 500 + n, title: `Backlog item ${n + 1}`, issueType: n % 3 === 0 ? "Bug" : "Task", labels: [], state: "open", parentNumber: null, url: null, pullState: "not_pulled", ignoreReason: null, itemId: null, updatedAt: "2026-11-01T10:00:00Z" }));

/** Jira-shaped issues for the test page: the project key is the group, the number is the key's number. */
const JIRA_SAMPLE: IncomingIssue[] = [
  { id: "j1", repo: "PLAT", number: 12, title: "Checkout redesign", issueType: "Epic", labels: ["payments"], state: "open", parentNumber: null, url: "https://acme.example/browse/PLAT-12", pullState: "not_pulled", ignoreReason: null, itemId: null, updatedAt: "2026-11-01T10:00:00Z" },
  { id: "j2", repo: "PLAT", number: 15, title: "Fix typo on the invoice page", issueType: "Task", labels: [], state: "open", parentNumber: 12, url: "https://acme.example/browse/PLAT-15", pullState: "not_pulled", ignoreReason: null, itemId: null, updatedAt: "2026-10-30T10:00:00Z" },
  { id: "j3", repo: "GROW", number: 4, title: "Referral programme", issueType: "Epic", labels: [], state: "open", parentNumber: null, url: "https://acme.example/browse/GROW-4", pullState: "not_pulled", ignoreReason: null, itemId: null, updatedAt: "2026-10-28T10:00:00Z" },
];

export function SyncHarness({ scenario, newIssues }: { scenario: string; newIssues?: string }) {
  const [open, setOpen] = useState(false);
  const [calls, setCalls] = useState<string[]>([]);
  const [closed, setClosed] = useState<string[]>([]);
  const api = useMemo(() => fakeApi(scenario, (c) => setCalls((prev) => [...prev, c]), scenario === "jira" ? { jira: fakeRemoved(scenario, (c, t) => setClosed((prev) => [...prev, `${c}:${t ?? "-"}`])) } : scenario === "githubremoved" || scenario === "githubstopped" ? { github: fakeGithubRemoved((c, t) => setClosed((prev) => [...prev, `${c}:${t ?? "-"}`]), scenario === "githubstopped" ? GH_STOPPED : GH_REMOVED) } : undefined), [scenario]);
  const [refreshes, setRefreshes] = useState(0);
  // `rerender`: the page renders again every 100 ms and hands the dialog a NEW list of ids each time (as the side panel did), and counts the checks it starts
  const [, setTick] = useState(0);
  const [starts, setStarts] = useState(0);
  useEffect(() => { if (scenario !== "rerender") return; const t = setInterval(() => setTick((n) => n + 1), 100); return () => clearInterval(t); }, [scenario]);
  const counted = useMemo(() => ({ ...api, start: (...a: Parameters<typeof api.start>) => { setStarts((n) => n + 1); return api.start(...a); } }), [api]);
  const [reloads, setReloads] = useState(0);
  const newItems = useMemo(() => fakeNewItems(newIssues, () => setRefreshes((n) => n + 1)), [newIssues]);
  // stable between renders: a new function each time would restart the dialog's first step whenever a counter below changes
  const trackersOf = useCallback(async () => [newItems?.tracker ?? "github"], [newItems]);
  return (
    <div className="shell" data-ux="v2"><main className="content">
      <button type="button" className="btn" onClick={() => setOpen(true)}>Open sync</button>
      <output data-testid="calls">{calls.join(",")}</output>
      <output data-testid="refreshes">{refreshes}</output>
      <output data-testid="starts">{starts}</output>
      <output data-testid="reloads">{reloads}</output>
      <output data-testid="closed">{closed.join(",")}</output>
      {open && <GithubPushDialog ids={scenario === "rerender" ? [...IDS] : scenario === "many" ? MANY : IDS} pickedIds={scenario === "create" ? [IDS[0]!] : []} api={counted} newItems={newItems} trackersOf={trackersOf} onClose={() => setOpen(false)} onDone={() => setReloads((n) => n + 1)} />}
    </main></div>
  );
}
