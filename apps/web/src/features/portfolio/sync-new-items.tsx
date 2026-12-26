"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { combinedSource, combinedTerms } from "@/features/incoming/combined-source";
import { EpicsView } from "@/features/incoming/epics-view";
import { IncomingView } from "@/features/incoming/incoming-view";
import type { EpicCoverage } from "@/features/incoming/load-epics";
import type { IncomingIssue, Ownership } from "@/features/incoming/types";
import { StatusPill } from "../../components/status-pill";
import type { NewItemsConfig } from "./new-items";

/** More new items than this and the list to filter and choose from opens by itself (a first sync, or a newly connected repository). */
export const AUTO_BROWSE = 25;
/** The longest to wait for the tracker before the count of what is already known is shown. */
const REFRESH_WAIT_MS = 8000;

export type Staged = { issue: IncomingIssue; projectId: string; ownership: Ownership };
export type Added = { id: string; ok: boolean; reason: string | null; itemId?: string | null; itemCode?: string | null; note?: string };

/**
 * The new items of the connected trackers inside the Sync screen (#808 slice 4): how many wait, which ones the person chose to add, and
 * adding them when the screen's one button is pressed. Nothing is written to a tracker by any of it.
 */
export function useNewItems(configs: NewItemsConfig[]) {
  const usable = useMemo(() => configs.filter((c) => c.canEdit), [configs]);
  const source = useMemo(() => (usable.length ? combinedSource(usable) : null), [usable]);
  const terms = useMemo(() => (usable.length ? combinedTerms(usable) : null), [usable]);
  const [count, setCount] = useState<number | null>(null);
  const [first, setFirst] = useState<number | null>(null); // how many were known when the screen opened
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()); // chosen, then unticked again on the review screen
  const [added, setAdded] = useState<Record<string, Added>>({});
  const [undone, setUndone] = useState(false);

  const recount = useCallback(async () => {
    if (!source) return;
    const n = await source.load().then((r) => r.issues.filter((i) => i.pullState === "not_pulled").length, () => 0);
    setCount(n);
    setFirst((f) => f ?? n);
  }, [source]);

  useEffect(() => {
    let live = true;
    if (!source) return;
    (async () => {
      // what is already known shows at once; the trackers are then read lightly, so an issue created a minute ago is in the list
      await recount();
      // projects with no tracker come with GitHub's list; Jira items go to their linked project
      const p = await (usable.find((c) => c.tracker === "github") ?? usable[0]!).projects().catch(() => []);
      if (live) setProjects(p);
      const said = await Promise.all(usable.map((c) => Promise.race([c.refresh?.().catch(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, REFRESH_WAIT_MS))])));
      if (!live) return;
      setNotice(said.filter((x): x is string => typeof x === "string").join(" ") || null);
      await recount();
    })();
    return () => { live = false; };
  }, [source, usable, recount]);

  const stage = useCallback((issues: IncomingIssue[], projectId: string, ownership: Ownership) => {
    setStaged((s) => [...s.filter((x) => !issues.some((i) => i.id === x.issue.id)), ...issues.map((issue) => ({ issue, projectId, ownership }))]);
    setOff((o) => new Set([...o].filter((id) => !issues.some((i) => i.id === id))));
  }, []);
  const tick = (id: string, on: boolean) => setOff((o) => { const n = new Set(o); if (on) n.delete(id); else n.add(id); return n; });
  const chosen = staged.filter((x) => !off.has(x.issue.id) && !added[x.issue.id]?.ok);
  const stagedIds = useMemo(() => new Set(staged.map((x) => x.issue.id)), [staged]);

  /** Adds the ticked ones: one call per project and ownership. One failing never stops the others. True when at least one was added. */
  const apply = async () => {
    if (!source) return false;
    const groups = new Map<string, Staged[]>();
    for (const x of chosen) { const k = `${x.issue.tracker}|${x.projectId}|${x.ownership}`; groups.set(k, [...(groups.get(k) ?? []), x]); }
    let any = false;
    for (const g of groups.values()) {
      const ids = g.map((x) => x.issue.id);
      const r = await source.pullIn(ids, g[0]!.projectId, g[0]!.ownership).catch((): Added[] => []);
      // a whole call refused comes back as one outcome without an id, or nothing at all
      const whole = r.find((o) => !o.id)?.reason ?? "It could not be added. Try again.";
      any = any || r.some((o) => o.ok);
      setAdded((a) => ({ ...a, ...Object.fromEntries(ids.map((id) => [id, r.find((o) => o.id === id) ?? { id, ok: false, reason: whole }])) }));
    }
    setUndone(false);
    return any;
  };
  const addedOk = Object.values(added).filter((a) => a.ok);
  /** Removes the initiatives this screen just created again, and puts their issues back in the list. */
  const undo = async () => {
    if (!source) return;
    const d = await source.discardItems(addedOk.map((a) => a.itemId).filter((x): x is string => !!x));
    if (!d.ok) { setNotice(`Could not undo: ${d.error}`); return; }
    await source.setState(addedOk.map((a) => a.id), "not_pulled", null);
    setAdded({}); setStaged([]); setUndone(true);
    await recount();
  };

  return { source, terms, usable, count, first, projects, notice, staged, stagedIds, off, tick, chosen, added, addedOk, apply, stage, undo, undone, recount };
}
export type NewItems = ReturnType<typeof useNewItems>;

const where = (x: Staged, projects: { id: string; name: string }[]) =>
  `${x.issue.tracker === "jira" ? "into its linked project" : `into ${projects.find((p) => p.id === x.projectId)?.name ?? "the project"}`}, ${x.ownership === "push" ? "owned by Product Velocity" : "read only"}`;

/** The "New to Product Velocity" group of the review screen. */
export function NewItemsGroup({ items, pages, hidden, locked, onBrowse }: { items: NewItems; /** Pages asked to be imported: rows of the same group. */ pages: React.ReactNode[]; /** Filtered out by the place chips. */ hidden: (tracker: "GitHub" | "Jira") => boolean; locked: boolean; onBrowse: () => void }) {
  const rows = items.staged.filter((x) => !hidden(x.issue.tracker === "jira" ? "Jira" : "GitHub"));
  const tracked = Boolean(items.source);
  if (pages.length === 0 && (!tracked || (rows.length === 0 && !items.count && !items.notice && !items.undone))) return null;
  const waiting = Math.max(0, (items.count ?? 0) - items.staged.filter((x) => !items.added[x.issue.id]?.ok).length);
  return (
    <section className="sync-group" aria-label="New to Product Velocity">
      <header className="sync-group-head">
        <h3>New to Product Velocity{rows.length + pages.length > 0 ? ` (${rows.length + pages.length})` : ""}</h3>
        <span className="muted">{tracked ? `${waiting} more in ${items.terms!.tracker}, not yet in Product Velocity${rows.length ? `; ${rows.length} chosen` : ""}. ` : ""}Nothing is added unless you choose it.</span>
        {!locked && tracked && <button type="button" className="btn" onClick={onBrowse}>Filter and choose</button>}
      </header>
      {items.notice && <p role="alert" className="error">{items.notice}</p>}
      {items.undone && <p role="status">Removed the new initiatives again.</p>}
      {rows.length + pages.length > 0 && (
        <ul className="push-list sync-list" aria-label="Items to add">
          {rows.map((x) => {
            const a = items.added[x.issue.id];
            const on = !items.off.has(x.issue.id) && !a?.ok;
            const ref = items.terms!.ref(x.issue);
            return (
              <li key={x.issue.id} className={`sync-row${on ? " sync-row-on" : ""}`}>
                <label className="sync-row-main">
                  <input type="checkbox" checked={on} disabled={locked || a?.ok} aria-label={`Add ${ref} ${x.issue.title}`} onChange={(e) => items.tick(x.issue.id, e.target.checked)} />
                  <span><strong>{ref}</strong> {x.issue.title} <span className="sync-tag">{x.issue.tracker === "jira" ? "Jira" : "GitHub"}</span> <StatusPill value={a?.ok ? "Added" : "New"} tone={a?.ok ? "good" : "info"} /></span>
                </label>
                <div className="sync-row-body">
                  <span className="muted">{a?.ok ? `Added as ${a.itemCode ?? "an initiative"}.` : where(x, items.projects)}</span>
                  {a?.note && <p className="muted">{a.note}</p>}
                  {a && !a.ok && <p role="alert" className="error">{a.reason}</p>}
                </div>
              </li>
            );
          })}
          {pages}
        </ul>
      )}
    </section>
  );
}

/** The epics of one tracker that no initiative covers, read when the person asks for them. */
function Epics({ config }: { config: NewItemsConfig }) {
  const [data, setData] = useState<EpicCoverage | "error" | null>(null);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    let live = true;
    config.epics!().then((d) => { if (live) setData(d); }, () => { if (live) setData("error"); });
    return () => { live = false; };
  }, [config, reads]);
  if (data === null) return <p role="status" className="muted">Loading the epics…</p>;
  if (data === "error") return <p role="alert" className="error">The {config.name} epics could not be loaded.</p>;
  return <EpicsView tracker={config.tracker} rows={data.rows} initiatives={data.initiatives} projects={data.projects} lastRead={data.lastRead} canEdit={config.canEdit} canAdmin={config.canAdmin} onReload={() => setReads((n) => n + 1)} />;
}

/** The full filtered list, inside the Sync window: new, ignored and already in, plus the epics. Chosen rows go back to the review screen. */
export function NewItemsBrowse({ items, onBack, onChanged }: { items: NewItems; onBack: () => void; onChanged?: () => void }) {
  const [view, setView] = useState<"items" | "github" | "jira">("items");
  const epicConfigs = items.usable.filter((c) => c.epics);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus(); }, []);
  return (
    <div className="sync-browse">
      <div className="push-filters" role="group" aria-label="What to look at">
        <button ref={back} type="button" className="btn" onClick={onBack}>← Back to review</button>
        {epicConfigs.length > 0 && <button type="button" className={`chip${view === "items" ? " chip-on" : ""}`} aria-pressed={view === "items"} onClick={() => setView("items")}>New items</button>}
        {epicConfigs.map((c) => <button key={c.tracker} type="button" className={`chip${view === c.tracker ? " chip-on" : ""}`} aria-pressed={view === c.tracker} onClick={() => setView(c.tracker)}>{c.name} epics</button>)}
      </div>
      {view === "items"
        ? <IncomingView embedded terms={items.terms!} source={items.source!} projects={items.projects} stagedIds={items.stagedIds} canEdit canAdmin={items.usable.some((c) => c.canAdmin)}
            onStage={(issues, project, ownership) => { items.stage(issues, project, ownership); onBack(); }} {...(onChanged ? { onChanged } : {})} />
        : <Epics key={view} config={items.usable.find((c) => c.tracker === view)!} />}
    </div>
  );
}
