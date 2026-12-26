"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { checkBoard, confirmSync, listSync, syncTrackers } from "@/app/(workspace)/portfolio/sync";
import type { KnownItem, SyncApi } from "@/lib/tracker/sync-router";
import { parseAccountPath } from "@/lib/account-path";
import { RemovedSection } from "./removed-section";
import { ConfluenceRequestItem, ConfluenceRow, needsChoice, useConfluenceSync } from "./confluence-to-send";
import { keyOf, nameOf, SyncRow, type ItemDetail } from "./sync-row";
import { closeRemovedInJira, listRemovedInJira } from "@/app/(workspace)/portfolio/jira-removed";
import { closeRemovedInGithub, listRemovedInGithub } from "@/app/(workspace)/portfolio/github-removed";
import type { NewItemsConfig } from "./new-items";
import { AUTO_BROWSE, NewItemsBrowse, NewItemsGroup, useNewItems } from "./sync-new-items";
import { SyncBar } from "./sync-bar";
import { changesTitle, summaryText, type SummaryKey, applyBoardLines, boardCandidates, checkOrder, chunk, CHECK_CHUNK, inParallel, PARALLEL_CHECKS, dropWritten, failedCard, groupOf, mergeChecked, replaceResults, tickedAtFirst, writeAll, writingLabel, type SyncGroup, type WrittenOne } from "./sync-progress";
import type { PlanItem, PushItemResult, ReceiveItem, SyncChoice, SyncPreview, TakenOver } from "@/lib/github/push-types";

/** One batch of the check, over a plain request so that batches run side by side (server actions queue). The account stays the one in the address. */
const check: SyncApi["start"] = async (ids) => {
  const account = parseAccountPath(window.location.pathname);
  const res = await fetch(`${account ? `/w/${account.tenantId}` : ""}/api/sync/check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
  if (!res.ok) throw new Error(`The check answered ${res.status}.`);
  return res.json();
};

/** The three server calls the dialog makes, routed to the sync engine of each initiative's tracker; a test page passes fakes. */
const REAL_API: SyncApi = { list: listSync, start: check, board: checkBoard, confirm: confirmSync, removed: { jira: { list: listRemovedInJira, close: closeRemovedInJira }, github: { list: listRemovedInGithub, close: closeRemovedInGithub } } };

type Props = { ids: string[]; /** The initiatives the person picked themselves (selected rows, or the one whose panel they are in): only these start ticked for a NEW issue. */ pickedIds?: string[]; api?: SyncApi; /** Given, the screen also offers what is new in the trackers, to choose from and add (#808 slice 4). */ newItems?: NewItemsConfig | NewItemsConfig[]; /** Which trackers the initiatives belong to, for the words on the screen. The real thing asks the server. */ trackersOf?: (ids: string[]) => Promise<string[]>; onClose: () => void; onDone?: () => void; /** Texts taken over from GitHub (already saved): the grid shows them and makes them one undo step. */ onTakenOver?: (changes: TakenOver[]) => void };
type Cards = { received: ReceiveItem[]; send: PlanItem[] };
/** What the screen showed when the person pressed the button: the rows stay where they are and get their result. */
type Run = Cards & { todo: string[]; results: PushItemResult[]; details: Record<string, ItemDetail> };
type Phase =
  | { kind: "loading" }
  /** `written`: what was already written before a stop (GitHub changed for one initiative), kept for the final list. */
  | ({ kind: "preview" } & SyncPreview & { notice?: string; written?: PushItemResult[] })
  | ({ kind: "writing"; done: number; total: number } & Run)
  | ({ kind: "done" } & Run)
  | { kind: "error"; message: string };

const defaults = (received: ReceiveItem[]): Record<string, "pv" | "github"> => {
  const out: Record<string, "pv" | "github"> = {};
  for (const r of received) for (const c of r.conflicts ?? []) if (c.defaultChoice) out[keyOf(r.id, c.field)] = c.defaultChoice;
  return out;
};
const LOST = "Sending did not finish for this initiative. Check the tracker (GitHub or Jira) before trying again: an issue may already have been created, and sending again will find it.";
/** The window names no single tracker: one sync can reach GitHub, Jira and Confluence (each row says which). */
const TITLE = "Sync with delivery platforms";
const TITLE_DONE = "Synced with delivery platforms";
type Place = "all" | "GitHub" | "Jira" | "Confluence";

/**
 * Sync with GitHub: checks GitHub first (and applies what GitHub owns), then shows exactly what would be written to GitHub and waits
 * for the person to confirm. Nothing is sent before that. With nothing to send it still shows what the check found, and offers Done.
 */
export function GithubPushDialog({ ids: idsProp, pickedIds, api = REAL_API, newItems, trackersOf = syncTrackers, onClose, onDone, onTakenOver }: Props) {
  // The caller may build the list again on every render (the side panel passes `[itemId]`). The check must not start over each time that happens: it saves what it
  // reads, which makes the panel render again, which would start the check again without end ("Checked 0 of 1" for ever). So the list only changes when its contents do.
  const idsKey = idsProp.join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo(() => idsProp, [idsKey]);
  const titleId = useId();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const configs = useMemo(() => (newItems ? (Array.isArray(newItems) ? newItems : [newItems]) : []), [newItems]);
  const items = useNewItems(configs);
  // a first sync (or a newly connected repository) opens the list by itself, until the person goes back
  const [browse, setBrowsing] = useState<boolean | null>(null);
  const browsing = browse ?? (items.first ?? 0) > AUTO_BROWSE;
  const [only, setOnly] = useState<SummaryKey | null>(null); // a count of the summary line was pressed: show that section alone
  const [active, setActive] = useState<string[]>([]); // the initiatives being checked right now
  const [trackerNames, setTrackerNames] = useState(""); // empty until the trackers are known: the window then says "Sync", not a guess
  // the tracker names are looked up so the "Checking…" text says Jira for a Jira project
  useEffect(() => {
    let live = true;
    trackersOf(ids).then(
      (ts) => { if (live) setTrackerNames(ts.length ? ts.map((t) => (t === "jira" ? "Jira" : t === "gitlab" ? "GitLab" : "GitHub")).join(" and ") : "GitHub"); },
      () => { if (live) setTrackerNames("GitHub"); }, // cannot tell: behave as before (GitHub)
    );
    return () => { live = false; };
  }, [ids, trackersOf]);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const [choices, setChoices] = useState<Record<string, "pv" | "github">>({});
  const [place, setPlace] = useState<Place>("all"); // the filter by where a row lives

  const [progress, setProgress] = useState<{ done: number; total: number } | null>({ done: 0, total: ids.length });
  const [known, setKnown] = useState<KnownItem[]>([]); // listed at once, before any tracker is read
  const [retrying, setRetrying] = useState<string | null>(null);
  const [removedBusyBy, setRemovedBusyBy] = useState<Record<string, boolean>>({}); // closing removed initiatives' issues: the main send waits
  const removedBusy = Object.values(removedBusyBy).some(Boolean);
  const picksRef = useRef<SyncChoice[]>([]); // the choices of the last confirm, so one failed initiative can be sent again on its own
  const [ticks, setTicks] = useState<Record<string, boolean>>({}); // what the person ticked or unticked by hand
  const [leftOut, setLeftOut] = useState<string[]>([]); // codes left unticked at the last confirm, for the confirmed screen

  // Confluence pages are read once the tracker check is through, and only once
  const confluence = useConfluenceSync(ids, progress === null && phase.kind !== "loading" && phase.kind !== "error");

  // the initiatives are listed at once from what Product Velocity knows; the check then runs a few batches side by side, edited ones first, so
  // rows are filled in as they are ready; the board is read once at the end
  useEffect(() => {
    let live = true;
    (async () => {
      let state = { received: [] as ReceiveItem[], send: [] as PlanItem[] };
      let account = "";
      let stopped = false;
      setProgress({ done: 0, total: ids.length });
      const list = (await api.list?.(ids).catch(() => null)) ?? [];
      if (!live) return;
      setKnown(list);
      await inParallel(chunk(checkOrder(ids, list), CHECK_CHUNK), PARALLEL_CHECKS, async (part) => {
        if (!live || stopped) return;
        setActive((a) => [...a, ...part]);
        const r = await api.start(part, { board: false }).catch(() => null);
        setActive((a) => a.filter((id) => !part.includes(id)));
        if (!live || stopped) return;
        if (r && !r.ok) { stopped = true; setPhase({ kind: "error", message: r.error }); setProgress(null); return; }
        const fresh = r ? { received: r.received, send: r.send } : { received: part.map(failedCard), send: [] };
        if (r) account = r.account;
        state = mergeChecked(ids, state, fresh);
        setChoices((prev) => ({ ...defaults(state.received), ...prev }));
        setPhase({ kind: "preview", ...state, account });
        setProgress({ done: state.received.length, total: ids.length });
      });
      if (!live || stopped) return;
      const linked = boardCandidates(state.received);
      if (linked.length > 0) {
        const b = await api.board(linked).catch(() => null);
        if (!live) return;
        if (b && b.ok) { state = { ...state, received: applyBoardLines(state.received, b.lines, b.failed) }; setPhase({ kind: "preview", ...state, account }); }
      }
      setProgress(null);
    })();
    return () => { live = false; };
  }, [ids, api]);

  /** Checks one initiative again after its card said it could not be checked. */
  const retry = async (id: string) => {
    setRetrying(id);
    const r = await api.start([id], { board: false }).catch(() => null);
    setRetrying(null);
    if (!r || !r.ok) return;
    setPhase((p) => (p.kind === "preview" ? { ...p, ...mergeChecked(ids, p, { received: r.received, send: r.send }) } : p));
    setChoices((prev) => ({ ...defaults(r.received), ...prev }));
  };
  useEffect(() => { confirmRef.current?.focus(); }, [phase.kind]);

  const preview = phase.kind === "preview" ? phase : null;
  const run = phase.kind === "writing" || phase.kind === "done" ? phase : null;
  const cards: Cards | null = preview ?? run; // the rows on screen
  const conflicts = cards ? cards.received.flatMap((r) => (r.conflicts ?? []).map((c) => ({ r, c }))) : [];
  const unchosen = conflicts.filter(({ r, c }) => !choices[keyOf(r.id, c.field)]);
  // what a confirm will write to GitHub: the plan's sends, plus every initiative where Product Velocity's text was chosen over GitHub's
  const sendIds = new Set(cards ? cards.send.filter((p) => p.action === "create" || p.action === "update" || p.ready?.will || p.statusSync?.will || p.epics?.some((x) => x.will)).map((p) => p.id) : []);
  for (const { r, c } of conflicts) if (choices[keyOf(r.id, c.field)] === "pv") sendIds.add(r.id);
  for (const r of cards?.received ?? []) if (r.assigneeSend) sendIds.add(r.id); // assignees changed in Product Velocity go out with the send
  for (const { r, c } of conflicts) if (c.field === "block" && choices[keyOf(r.id, c.field)] === "github" && !conflicts.some((x) => x.r.id === r.id && x.c.field !== "block" && choices[keyOf(r.id, x.c.field)] === "pv")) sendIds.delete(r.id);
  // only what is ticked is sent; an unticked initiative is left out altogether (nothing applied, nothing written)
  const isTicked = (id: string) => ticks[id] ?? tickedAtFirst(cards?.send.find((p) => p.id === id)?.action, pickedIds?.includes(id) ?? false);
  const sending = [...sendIds].filter(isTicked);
  const overwrites = conflicts.filter(({ r, c }) => isTicked(r.id) && choices[keyOf(r.id, c.field)] === "pv").length;
  // only initiatives with something to apply or send go to the confirm, which checks GitHub again for exactly those. One with a conflict that
  // has no choice is left out altogether and waits for the next sync (the engines write nothing for an unsettled initiative)
  const waits = new Set(unchosen.map(({ r }) => r.id));
  const actionIds = preview ? ids.filter((id) => !waits.has(id) && (sendIds.has(id) ? isTicked(id) : conflicts.some((x) => x.r.id === id))) : [];
  const needsConfirm = actionIds.length > 0 || confluence.chosen.length > 0 || confluence.creating.length > 0 || items.chosen.length > 0;
  const checking = progress !== null || confluence.loading;
  // what was read from the tracker is already saved when the preview shows, so leaving the window after a preview (Done, Cancel or Escape) reloads the grid and the open panels: nothing to send must not mean nothing to show
  const closeAfterPreview = () => { if (preview) onDone?.(); onClose(); };
  const planOf = (id: string) => cards?.send.find((p) => p.id === id);
  const trackerLabel = cards && cards.received.length > 0 && cards.received.every((r) => r.tracker === "jira") ? "Jira" : cards && cards.received.some((r) => r.tracker === "jira") ? "GitHub and Jira" : "GitHub";

  // what the button says it will do
  const creates = (t: "GitHub" | "Jira") => actionIds.filter((id) => sendIds.has(id) && planOf(id)?.action === "create" && nameOf(preview?.received.find((r) => r.id === id)?.tracker) === t).length;
  const updates = actionIds.filter((id) => sendIds.has(id) && planOf(id)?.action !== "create").length + confluence.chosen.length;
  const adds = items.chosen.length + confluence.creating.filter((q) => q.kind === "import").length;
  const newPages = confluence.creating.filter((q) => q.kind === "publish").length;
  const parts = [...(adds ? [`add ${adds} to Product Velocity`] : []), ...(["Jira", "GitHub"] as const).flatMap((t) => (creates(t) ? [`create ${creates(t)} in ${t}`] : [])), ...(newPages ? [`create ${newPages} in Confluence`] : []), ...(updates ? [`update ${updates}`] : [])];
  const writesOut = actionIds.some((id) => sendIds.has(id)) || confluence.chosen.some((d) => d.state === "send") || newPages > 0;
  const buttonText = checking ? "Checking…" : !needsConfirm ? "Done" : parts.length ? `Apply: ${parts.join(" · ")}` : "Apply";

  // "Keep GitHub for all" skips the values that cannot be taken over from the board: those stay Keep Product Velocity
  const choose = (all: "pv" | "github") => setChoices(Object.fromEntries(conflicts.map(({ r, c }) => [keyOf(r.id, c.field), c.githubPullable === false ? "pv" : c.pvPossible === false ? "github" : all])));
  /** Writes one initiative. GitHub is read again for it first: an edit made since the preview is returned instead of overwritten. */
  const writeOne = async (id: string, code: string, picks: SyncChoice[]): Promise<WrittenOne> => {
    try {
      const r = await api.confirm([id], picks.filter((x) => x.itemId === id));
      if (r.ok) return { kind: "result", results: r.results, taken: r.taken };
      if (r.stale) return { kind: "stale", stale: r.stale, error: r.error };
      return { kind: "result", results: [{ id, code, outcome: "error", message: r.error }], taken: [] };
    } catch {
      return { kind: "lost", results: [{ id, code, outcome: "error", message: LOST }] };
    }
  };
  /** Tells the grid what changed, once, after the writing stopped or finished. */
  const finish = (taken: TakenOver[]) => {
    // the grid knows the G2M date by its dictionary key, not by its column
    if (taken.length > 0) onTakenOver?.(taken.map((t) => (t.field === "end_date" ? { ...t, field: "g2m_date_est" as never } : t)));
    router.refresh();
    onDone?.();
  };

  // one initiative at a time, so the person sees "Writing x/y" and each result as it is ready; one failing never stops the others. Confluence follows.
  const send = async () => {
    if (!preview) return;
    const picks: SyncChoice[] = conflicts.filter(({ r }) => !waits.has(r.id)).map(({ r, c }) => ({ itemId: r.id, field: c.field, choice: choices[keyOf(r.id, c.field)]!, ghHash: c.ghHash }));
    picksRef.current = picks;
    const shown = { received: preview.received, send: preview.send };
    const codeOf = (id: string) => shown.received.find((r) => r.id === id)?.code ?? "";
    const todo = actionIds;
    // kept across a stop and a second confirm: the written ones leave the preview, the unticked ones stay
    setLeftOut([...sendIds].filter((id) => !waits.has(id) && !isTicked(id)).map(codeOf));
    // what came in and how conflicts were settled, kept for the rows once they are written
    const details: Record<string, ItemDetail> = Object.fromEntries(shown.received.map((c) => [c.id, { tracker: c.tracker ?? "github", received: c.received, settled: waits.has(c.id) ? [] : (c.conflicts ?? []).map((x) => ({ label: x.label, kept: (choices[keyOf(c.id, x.field)] === "pv" ? "pv" : "tracker") as "pv" | "tracker" })) }]));
    const rows = { ...shown, todo, details };
    setPhase({ kind: "writing", done: 0, total: todo.length, results: preview.written ?? [], ...rows });
    const written = await writeAll({
      todo, codeOf, start: preview.written ?? [], writeOne: (id) => writeOne(id, codeOf(id), picks),
      onProgress: (done, total, results) => setPhase({ kind: "writing", done, total, results, ...rows }),
    });
    if (written.stopped) {
      // GitHub changed for this one: it goes back to the preview with the new difference; those after it wait there too, and so does Confluence
      const { id, stale, error } = written.stopped;
      const open = mergeChecked(ids, dropWritten(shown, new Set(todo.slice(0, written.stopped.index))), { received: stale.received, send: stale.send });
      setChoices((prev) => ({ ...Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${id}:`))), ...defaults(stale.received) }));
      setPhase({ kind: "preview", account: preview.account, ...open, notice: error, written: written.results });
    } else {
      if (confluence.chosen.length > 0 || confluence.creating.length > 0) await confluence.apply();
      if (items.chosen.length > 0) await items.apply();
      setPhase({ kind: "done", results: written.results, ...rows });
    }
    finish(written.taken);
  };

  /** Sends one failed or unsent initiative again with the choices made before. */
  const sendAgain = async (id: string) => {
    if (phase.kind !== "done") return;
    const results = phase.results;
    setRetrying(id);
    const code = results.find((r) => r.id === id)?.code ?? "";
    const o = await writeOne(id, code, picksRef.current);
    setRetrying(null);
    const fresh = o.kind === "stale" ? [{ id, code, outcome: "error" as const, message: `${o.error} Close this window and sync again.` }] : o.results;
    setPhase({ ...phase, results: replaceResults(results, id, fresh) });
    if (o.kind === "result") finish(o.taken);
  };

  const groups: Record<SyncGroup, ReceiveItem[]> = { choice: [], create: [], update: [], problem: [], instep: [] };
  for (const r of cards?.received ?? []) groups[groupOf(r, r.readOnly ? undefined : planOf(r.id), sendIds.has(r.id))].push(r);
  const places = [...new Set([...(cards?.received ?? []).map((r) => nameOf(r.tracker)), ...items.staged.map((x) => (x.issue.tracker === "jira" ? ("Jira" as const) : ("GitHub" as const))), ...(confluence.docs.length + confluence.requests.length ? ["Confluence" as const] : [])])];
  const inPlace = (r: ReceiveItem) => place === "all" || place === nameOf(r.tracker);
  const pages = place === "all" || place === "Confluence" ? confluence.docs : [];
  const asked = place === "all" || place === "Confluence" ? confluence.requests : [];
  const askedRows = (kind: "publish" | "import") => asked.filter((q) => q.kind === kind).map((q) => <ConfluenceRequestItem key={q.key} q={q} sync={confluence} locked={Boolean(run)} />);
  const received = (cards?.received ?? []).filter((r) => r.received.length > 0);
  const row = (r: ReceiveItem) => (
    <SyncRow key={r.id} r={r} plan={r.readOnly ? undefined : planOf(r.id)} sends={sendIds.has(r.id)} ticked={isTicked(r.id)} onTick={(on) => setTicks((t) => ({ ...t, [r.id]: on }))}
      choices={choices} onChoose={(field, choice) => setChoices((prev) => ({ ...prev, [keyOf(r.id, field)]: choice }))} checking={checking} retrying={retrying} onRecheck={() => retry(r.id)}
      done={run ? { results: run.results.filter((x) => x.id === r.id), detail: run.details[r.id], waiting: phase.kind === "writing" && run.todo.includes(r.id), canRetry: phase.kind === "done", onRetry: () => sendAgain(r.id) } : undefined} />
  );
  /** One group of the screen. `tickable`: the group has its own "Tick all". */
  const group = (title: string, label: string, list: ReceiveItem[], docs: typeof confluence.docs, note: string, tickable = false) => {
    const shown = list.filter(inPlace);
    if (shown.length + docs.length === 0) return null;
    const can = !run && tickable ? shown.filter((r) => sendIds.has(r.id)) : [];
    const on = can.filter((r) => isTicked(r.id)).length;
    return (
      <section className="sync-group" aria-label={title}>
        <header className="sync-group-head">
          <h3>{title} ({shown.length + docs.length})</h3>
          <span className="muted">{note}</span>
          {can.length > 1 && <label className="sync-all"><input type="checkbox" checked={on === can.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < can.length; }} onChange={(e) => setTicks((t) => ({ ...t, ...Object.fromEntries(can.map((r) => [r.id, e.target.checked])) }))} /> Tick all ({on} of {can.length})</label>}
        </header>
        <ul className="push-list sync-list" aria-label={label}>
          {shown.map(row)}
          {docs.map((d) => <ConfluenceRow key={d.id} d={d} sync={confluence} locked={Boolean(run)} />)}
        </ul>
      </section>
    );
  };
  // not checked yet: shown by name from the start, with nothing to tick until the tracker has been read
  const pending = preview && progress === null ? [] : known.filter((k) => !cards?.received.some((r) => r.id === k.id)).sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
  const stillChecking = pending.length > 0 && !run && (
    <section className="sync-group" aria-label="Still checking">
      <header className="sync-group-head"><h3>Still checking ({pending.length})</h3><span className="muted">Each moves to its group when its check is through.</span></header>
      <ul className="push-list" aria-label="Still checking">{pending.map((k) => <li key={k.id} className="muted"><strong>{k.code}</strong> {k.name} · Checking…</li>)}</ul>
    </section>
  );
  const createIn = [...new Set(groups.create.map((r) => nameOf(r.tracker)))].join(" and ") || trackerLabel;
  const toUpdate = pages.filter((d) => !needsChoice(d));
  const updateRows = groups.update.filter(inPlace);
  const updateTitle = changesTitle([...updateRows.map((r) => nameOf(r.tracker)), ...(toUpdate.some((d) => d.state === "send") ? ["Confluence"] : [])], toUpdate.some((d) => d.state === "receive"));
  const newTracked = place === "Confluence" ? 0 : (items.count ?? 0);
  const counts: Record<SummaryKey, number> = {
    choice: groups.choice.filter(inPlace).length + pages.filter(needsChoice).length,
    create: groups.create.filter(inPlace).length,
    pages: asked.filter((q) => q.kind === "publish").length,
    update: updateRows.length + toUpdate.length,
    new: newTracked + asked.filter((q) => q.kind === "import").length,
    problem: groups.problem.filter(inPlace).length,
    instep: groups.instep.filter(inPlace).length,
  };
  const summary = (Object.keys(counts) as SummaryKey[]).filter((k) => counts[k] > 0);
  const focus = only && counts[only] > 0 ? only : null;
  const shows = (k: SummaryKey) => focus === null || focus === k;
  const nowChecking = active.map((id) => known.find((k) => k.id === id)?.code).filter(Boolean);
  const checkingNow = nowChecking.length ? `checking ${nowChecking.slice(0, 3).join(", ")}${nowChecking.length > 3 ? " and more" : ""}` : undefined;
  const openConflicts = unchosen.length;
  const written = (o: PushItemResult["outcome"][]) => run?.results.filter((r) => o.includes(r.outcome)).length ?? 0;

  const working = phase.kind === "loading" || phase.kind === "writing" || (phase.kind === "preview" && progress !== null);
  const progressLabel = phase.kind === "writing"
    ? `${phase.done >= phase.total && confluence.applying ? "Writing to Confluence…" : phase.done >= phase.total && items.chosen.length > 0 ? "Adding to Product Velocity…" : writingLabel(phase.done, phase.total)} · keep this window open.`
    : phase.kind === "loading" ? `Checking${trackerNames ? ` ${trackerNames}` : ""}… ${progress ? `${progress.done} of ${progress.total}` : ""}`
    : `Checked ${progress?.done ?? ids.length} of ${ids.length}${progress ? "…" : ""}`;

  return (
    <div className="dialog-backdrop" onKeyDown={(e) => { if (e.key === "Escape" && phase.kind !== "writing") { e.stopPropagation(); if (browsing) setBrowsing(false); else closeAfterPreview(); } }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{phase.kind === "done" ? TITLE_DONE : TITLE}</h2>
        <SyncBar busy={working} label={progressLabel} done={phase.kind === "writing" ? phase.done : progress?.done ?? ids.length} total={phase.kind === "writing" ? phase.total : ids.length} {...(progress && checkingNow ? { now: checkingNow } : {})} />

        {phase.kind === "loading" && (
          <>
            <div className="sync-screen">{stillChecking}</div>
            <div className="dialog-actions"><button type="button" className="btn" onClick={onClose}>Cancel</button></div>
          </>
        )}
        {phase.kind === "error" && (
          <>
            <p role="alert" className="error">{phase.message}</p>
            <div className="dialog-actions"><button ref={confirmRef} type="button" className="btn" onClick={onClose}>Close</button></div>
          </>
        )}

        {cards && browsing && preview && <NewItemsBrowse items={items} onBack={() => { setBrowsing(false); void items.recount(); }} {...(onDone ? { onChanged: onDone } : {})} />}
        {cards && !(browsing && preview) && (
          <>
            {preview?.notice && <p role="alert" className="error"><strong>{preview.notice}</strong></p>}
            {preview?.written && preview.written.length > 0 && <p role="status" className="muted">Already written: {preview.written.map((w) => w.code).filter((c, i, a) => c && a.indexOf(c) === i).join(", ") || `${preview.written.length}`}. The ones below are still open.</p>}
            {phase.kind === "done" && <p role="status"><strong>{written(["created", "updated"])} written</strong>{written(["unchanged"]) > 0 && <>, {written(["unchanged"])} already up to date</>}{written(["error", "missing", "blocked"]) > 0 && <>, <span className="error">{written(["error", "missing", "blocked"])} not written</span></>}.</p>}

            {places.length > 1 && (
              <div className="push-filters" role="group" aria-label="Filter by place">
                {(["all", ...places] as Place[]).map((k) => <button key={k} type="button" className={`chip${place === k ? " chip-on" : ""}`} aria-pressed={place === k} onClick={() => setPlace(k)}>{k === "all" ? "All" : k}</button>)}
              </div>
            )}

            {summary.length > 0 && !run && (
              <div className="sync-summary" role="group" aria-label="Summary: show one section">
                {summary.map((k) => <button key={k} type="button" className={`sync-count sync-count-${k}${focus === k ? " chip-on" : ""}`} aria-pressed={focus === k} onClick={() => setOnly(focus === k ? null : k)}><span key={counts[k]} className="sync-bump">{summaryText(k, counts[k], createIn)}</span></button>)}
                {focus && <button type="button" className="link-button" onClick={() => setOnly(null)}>Show everything</button>}
              </div>
            )}

            <div className="sync-screen">
              {received.filter(inPlace).length > 0 && !run && focus === null && (
                <details className="sync-received">
                  <summary>Already brought into Product Velocity from {trackerLabel}: {received.filter(inPlace).length} {received.filter(inPlace).length === 1 ? "initiative" : "initiatives"} (show)</summary>
                  <ul className="push-list" aria-label="Already updated in Product Velocity">
                    {received.filter(inPlace).map((r) => (
                      <li key={r.id}>
                        <strong>{r.code}</strong> {r.name} <span className="sync-tag">{nameOf(r.tracker)}</span>
                        {r.received.map((l) => <span key={l.label} className="muted" style={{ display: "block" }}>{l.label}: {l.from ?? "empty"} → {l.to ?? "empty"}</span>)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {preview && preview.received.some((r) => r.tracker === "jira") && <p className="muted">Initiative Status is never set from Jira.</p>}

              {openConflicts > 0 && !run && conflicts.length > 1 && (
                <div className="dialog-actions" role="group" aria-label="Settle all conflicts at once">
                  <button type="button" className="btn" onClick={() => choose("pv")}>Keep Product Velocity for all conflicts</button>
                  <button type="button" className="btn" onClick={() => choose("github")}>Keep {trackerLabel} for all conflicts</button>
                </div>
              )}
              {shows("choice") && group("Needs your choice", "Needs your choice", groups.choice, pages.filter(needsChoice), "Changed on both sides. Left open if you do not choose.")}
              {shows("create") && group(`New in ${createIn}`, "New issues", groups.create, [], `Will be created in ${createIn}. Ticked only if you picked the initiative yourself.`, true)}
              {shows("pages") && askedRows("publish").length > 0 && (
                <section className="sync-group" aria-label="New in Confluence">
                  <header className="sync-group-head"><h3>New in Confluence ({askedRows("publish").length})</h3><span className="muted">Asked for, and created only if you tick it.</span></header>
                  <ul className="push-list sync-list" aria-label="New pages">{askedRows("publish")}</ul>
                </section>
              )}
              {shows("update") && group(updateTitle, "Changes to send", groups.update, toUpdate, "These exist on both sides. The arrow shows which way each one goes.", true)}
              {shows("problem") && group("Can’t sync", "Can’t sync", groups.problem, [], "Needs a fix first. Nothing is written for these.")}

              {/* written before a stop: they left the list when it was checked again */}
              {phase.kind === "done" && phase.results.some((x) => !phase.received.some((r) => r.id === x.id)) && (
                <ul className="push-list" aria-label="Written earlier">
                  {phase.results.filter((x) => !phase.received.some((r) => r.id === x.id)).map((x, i) => <li key={`${x.id}-${i}`} data-result={x.code}><strong>{x.code}</strong> · {x.outcome === "created" ? "Created" : x.outcome === "updated" ? "Updated" : x.outcome === "unchanged" ? "No change" : "Not written"}{x.message && <><br /><span className="muted">{x.message}</span></>}</li>)}
                </ul>
              )}

              {shows("new") && <NewItemsGroup items={items} pages={askedRows("import")} hidden={(t) => place !== "all" && place !== t} locked={Boolean(run)} onBrowse={() => setBrowsing(true)} />}
              {phase.kind === "done" && items.addedOk.length > 0 && <p><button type="button" className="btn" onClick={() => void items.undo().then(() => onDone?.())}>Undo adding {items.addedOk.length}</button></p>}

              {preview && (["github", "jira"] as const).map((t) => {
                const removedApi = api.removed?.[t];
                // GitHub is also the tracker of a project that has none yet (a card without a tracker is a GitHub card)
                return removedApi && progress === null && preview.received.some((r) => (r.tracker ?? "github") === t) ? (
                  <div key={t} style={focus !== null || (place !== "all" && place !== nameOf(t)) ? { display: "none" } : undefined}>
                    <RemovedSection api={removedApi} tracker={t} onBusy={(b) => setRemovedBusyBy((prev) => ({ ...prev, [t]: b }))} />
                  </div>
                ) : null;
              })}

              {focus === null && stillChecking}

              {shows("instep") && groups.instep.filter(inPlace).length > 0 && (
                <details className="sync-instep" open={focus === "instep" || undefined}>
                  <summary>No updates ({groups.instep.filter(inPlace).length})</summary>
                  <ul className="push-list" aria-label="No updates">{groups.instep.filter(inPlace).map(row)}</ul>
                </details>
              )}
              {phase.kind === "done" && leftOut.length > 0 && <p className="muted">Left out because they were not ticked: {leftOut.join(", ")}. Nothing was applied or written for them.</p>}

              {preview && (
                <details className="sync-sent">
                  <summary>What is sent</summary>
                  {preview.received.some((r) => r.tracker === "jira") && <p className="muted">To Jira: only the name, description, links, links to documents and files you chose to share, labels starting with “pv:”, the due date (G2M Date) and, where the Jira site has them mapped, the start date and priority; value, confidence, customers, decisions and other commercial fields never leave the app. Status is written only where an admin switched that on. Jira keeps a description in its own format; it is rewritten only when its text changed since the last sync, so a table, macro or mention in Jira is never flattened otherwise.</p>}
                  {preview.received.some((r) => r.tracker !== "jira") && <p className="muted">To GitHub: only the name, summary, description, hypothesis, links, links to documents and files you chose to share (private repositories only), a few labels, a milestone and the fields of the linked GitHub Project board; value, confidence, customers, decisions and other commercial fields never leave the app. The repository may be public. Text you or engineers write in the issue outside the marked block is kept; the marked block is overwritten the next time you send.</p>}
                  {confluence.docs.length + confluence.requests.length > 0 && <p className="muted">To Confluence: only the text of the document, with no note and no link back to Product Velocity.</p>}
                </details>
              )}
              {overwrites > 0 && preview && <p role="note" className="muted">Keep Product Velocity replaces the text in {trackerLabel} with Product Velocity’s when you press the button.{preview.received.some((r) => r.tracker !== "jira") ? " Anything outside the marked block stays." : ""}</p>}
            </div>

            <div className="dialog-actions sync-foot">
              {preview && openConflicts > 0 && <span className="muted" role="status">{openConflicts === 1 ? "1 conflict stays" : `${openConflicts} conflicts stay`} open for later.</span>}
              {preview && needsConfirm && <button type="button" className="btn" onClick={closeAfterPreview}>Cancel</button>}
              {preview && <button ref={confirmRef} type="button" className={!needsConfirm ? "btn" : writesOut ? "btn btn-confirm" : "btn btn-primary"} disabled={checking || removedBusy} onClick={needsConfirm ? send : closeAfterPreview}>{buttonText}</button>}
              {phase.kind === "done" && <button ref={confirmRef} type="button" className="btn" onClick={onClose}>Close</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
