"use client";

import { GateStrip } from "../gates/gate-strip";
import { OutcomeReviewsSection } from "../gates/outcome-reviews";
import type { GateSource } from "../gates/gate-source";
import { syncLabel, syncPlatforms, syncTitle } from "./sync-label";
import { trackerShareOf } from "./share-state";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { EDITABLE_FIELDS, FIELD_BY_KEY, activitySources, activityEvents, filterActivity, groupActivityByDay, groupBursts, jiraActorOf, type JiraStatusRecord, canUndoActivity, isOpenableUrl, panelSections, trackerIssueLabel, type ActivityEvent, type ActivityRow } from "@pv/domain";
import type { PortfolioController } from "./controller";
import { DeleteDialog } from "./delete-dialog";
import { DocumentsTab } from "./documents-tab";
import { GithubPushDialog } from "./github-push-dialog";
import { FieldRow, type FieldCtx } from "./item-fields";
import { HeaderGroup, HeaderName } from "./header-edit";
import { FlaggedFields } from "./flagged-fields";
import { formatField, trackerDay } from "./format";
import { useStatus } from "./status-strip";
import type { IssueTreeRow, JiraTreeRow, Lookups } from "./types";
import { JiraEpicsGrid } from "./jira-epics-grid";
import { useUserPrefs } from "@/components/user-prefs";
import { AlignmentTab } from "./alignment-tab";
import { Overview } from "./overview-tab";
import { PanelBlock, PanelSection, Tiles } from "./panel-section";
import { OwnerRow } from "./tracker-parts";
export { SuggestionBanner, type HealthSuggestion } from "./overview-tab";
import { StatusPill } from "@/components/status-pill";
import { PILL_FIELDS, toneFor } from "@/components/status-tone";
import { PANEL_WIDTH_DEFAULT, PANEL_WIDTH_MIN, clampPanelWidth } from "@/lib/user-prefs";
import { peopleOf } from "./people";

type Tab = "overview" | "spec" | "github" | "alignment" | "activity";
const tabsFor = (tracker: "GitHub" | "Jira"): { id: Tab; label: string }[] => [
  { id: "overview", label: "Overview" },
  { id: "spec", label: "Spec" },
  { id: "github", label: tracker },
  { id: "alignment", label: "Alignment" },
  { id: "activity", label: "Activity" },
];
/** Which tracker an initiative belongs to: the one it is linked to, else its project's (a project without one counts as GitHub). */
export function trackerNameOf(lookups: Lookups, itemId: string, projectId: string | undefined): "GitHub" | "Jira" {
  if (lookups.github?.links[itemId]) return "GitHub";
  if (lookups.jira?.links[itemId]) return "Jira";
  return projectId && lookups.trackers?.projectTracker[projectId] === "jira" ? "Jira" : "GitHub";
}

/** The width of the peek panel: dragged by its left edge or with the arrow keys, remembered in the person's profile. */
function usePanelWidth(enabled: boolean) {
  const prefs = useUserPrefs();
  const [width, setWidth] = useState(() => clampPanelWidth(prefs?.panelWidth ?? PANEL_WIDTH_DEFAULT));
  const [dragging, setDragging] = useState(false);
  const latest = useRef(width);
  const start = useRef<{ x: number; w: number } | null>(null);
  const apply = useCallback((w: number) => { const c = clampPanelWidth(w, window.innerWidth); latest.current = c; setWidth(c); }, []);
  const save = useCallback(() => prefs?.savePanelWidth(latest.current), [prefs]);
  // a window that shrinks never leaves the panel wider than allowed
  useEffect(() => {
    if (!enabled) return;
    const onResize = () => setWidth((w) => clampPanelWidth(w, window.innerWidth));
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [enabled]);
  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, w: latest.current }; setDragging(true); },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => { if (start.current) apply(start.current.w + (start.current.x - e.clientX)); },
    onPointerUp: () => { if (!start.current) return; start.current = null; setDragging(false); save(); },
    onPointerCancel: () => { start.current = null; setDragging(false); },
    onDoubleClick: () => { apply(PANEL_WIDTH_DEFAULT); save(); },
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 96 : 24;
      if (e.key === "ArrowLeft") apply(latest.current + step);
      else if (e.key === "ArrowRight") apply(latest.current - step);
      else if (e.key === "Home") apply(PANEL_WIDTH_DEFAULT);
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
    onKeyUp: (e: React.KeyboardEvent<HTMLDivElement>) => { if (["ArrowLeft", "ArrowRight", "Home"].includes(e.key)) save(); },
  };
  return { width, dragging, handlers };
}

const GH_STATE = { open: "open", closed_completed: "closed (completed)", closed_not_planned: "closed (not planned)" } as const;
const defaultPageHref = (code: string) => `/portfolio/${encodeURIComponent(code)}`;

export type ItemPanelProps = {
  controller: PortfolioController;
  lookups: Lookups;
  itemId: string;
  me: string | null;
  mode: "peek" | "page";
  /** Position in the current view order, for "3 of 40" and the J/K buttons. */
  position?: { index: number; total: number };
  onClose?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  height?: number;
  /** Address of an item's page and of the roadmap (the test page uses its own). */
  pageHref?: (code: string) => string;
  backHref?: string;
  /** Decision gates: the lifecycle line with Request gate, Decide and Change phase. */
  gates?: GateSource;
};

/** The item panel: beside the grid ("peek") or as a page of its own. Same fields, same autosave and undo as the grid. */
export function ItemPanel({ controller, lookups, itemId, me, mode, position, onClose, onPrev, onNext, height, pageHref = defaultPageHref, backHref = "/portfolio", gates }: ItemPanelProps) {
  useStatus(controller);
  const row = controller.row(itemId);
  const trackerName = trackerNameOf(lookups, itemId, row?.home_project);
  const TABS = tabsFor(trackerName);
  // a link from the activity log opens the Spec tab: ?item=R-12&tab=spec
  const [tab, setTab] = useState<Tab>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "spec" ? "spec" : "overview"));
  const titleId = useId();
  const ctx = useMemo<FieldCtx>(() => ({ controller, lookups }), [controller, lookups]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pushGithub, setPushGithub] = useState(false);
  const syncIds = useMemo(() => [itemId], [itemId]); // stable: a new list on every render would restart the sync check
  const router = useRouter();
  const resize = usePanelWidth(mode === "peek");

  // the lists of this item (tags, links, ...) are read when the panel opens on it
  useEffect(() => {
    let cancelled = false;
    controller.loadRelated(itemId).then(() => { if (!cancelled) setLoadError(null); }, (e: Error) => { if (!cancelled) setLoadError(e.message); });
    return () => { cancelled = true; };
  }, [controller, itemId]);
  // moving to another item starts at the top of the Overview
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [itemId, tab]);

  if (!row) {
    return (
      <aside className={`item-panel item-panel-${mode}`} aria-label="Item" style={height ? { height } : undefined}>
        <p className="muted">This initiative no longer exists or you cannot see it.</p>
        {onClose && <button type="button" className="btn" onClick={onClose}>Close</button>}
      </aside>
    );
  }
  const project = lookups.projects.find((p) => p.id === row.home_project)?.name ?? "";

  return (
    <aside className={`item-panel item-panel-${mode}`} aria-labelledby={titleId} style={{ ...(height ? { height } : {}), ...(mode === "peek" ? { width: resize.width, flexBasis: resize.width } : {}) }} data-testid="item-panel">
      {mode === "peek" && (
        <div
          role="separator" aria-orientation="vertical" aria-label="Panel width. Drag, or use the left and right arrow keys; double-click to reset."
          aria-valuemin={PANEL_WIDTH_MIN} aria-valuenow={resize.width} tabIndex={0} className={resize.dragging ? "ip-resize ip-resize-on" : "ip-resize"} data-testid="panel-resize"
          {...resize.handlers}
        />
      )}
      <header className="ip-head">
        <div className="ip-nav">
          {mode === "peek" && onPrev && <button type="button" className="btn ip-icon" onClick={onPrev} aria-label="Previous initiative (K)" title="Previous (K)">↑</button>}
          {mode === "peek" && onNext && <button type="button" className="btn ip-icon" onClick={onNext} aria-label="Next initiative (J)" title="Next (J)">↓</button>}
          {position && <span className="muted ip-pos" aria-live="polite">{position.index + 1} of {position.total}</span>}
          <span className="ip-spacer" />
          {mode === "peek" && <Link className="btn ip-link ip-fullpage" href={pageHref(row.item_code)}>Open full page</Link>}
          {mode === "page" && <Link className="btn ip-link" href={backHref}>Back to the roadmap</Link>}
          {mode === "peek" && onClose && <button type="button" className="btn ip-icon" onClick={onClose} aria-label="Close panel (Esc)" title="Close (Esc)">×</button>}
        </div>
        <p className="ip-code mono">{row.item_code}{(() => { const l = lookups.github?.links[itemId]; const label = l ? trackerIssueLabel(l.url, l.number) : null; const j = l ? undefined : lookups.jira?.links[itemId]; if (j && isOpenableUrl(j.url)) return <a className="issue-link" href={j.url} target="_blank" rel="noreferrer noopener" aria-label={`Open issue ${j.issueKey} in a new tab`}>{j.issueKey}</a>; return label && isOpenableUrl(l?.url) ? <a className="issue-link" href={l.url!} target="_blank" rel="noreferrer noopener" aria-label={`Open issue ${label} in a new tab`}>{label}</a> : null; })()}{project && <span className="proj-pill">{project}</span>}</p>
        <HeaderName ctx={{ controller, lookups }} row={row} titleId={titleId} />
        <HeaderGroup ctx={{ controller, lookups }} row={row} project={project} />
        <ul className="ip-pills" aria-label="Phase and statuses">
          {([["Phase", "initiative_phase"], ["Status", "initiative_status"], ["Health", "health"], ["Planning", "planning_status"], ["Build", "status"]] as const).map(([label, key]) => row[key] ? <li key={key}><span className="muted">{label}</span> <StatusPill value={String(row[key])} tone={toneFor(key, String(row[key]))} /></li> : null)}
        </ul>
        <div className="ip-trackers">
        {lookups.github?.links[itemId] && (() => { const l = lookups.github!.links[itemId]!; return (
          <p className="ip-gh">
            GitHub: {l.url && l.number ? <a href={l.url} target="_blank" rel="noreferrer">issue #{l.number}</a> : "no issue yet"}
            {row.last_synced ? ` · last synced ${new Date(String(row.last_synced)).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : ""}
            {l.ghState ? ` · ${GH_STATE[l.ghState]}` : ""}{l.lastActivity ? ` · last activity ${trackerDay(l.lastActivity)}` : ""}
            {l.buildCompletedAt ? ` · build completed ${trackerDay(l.buildCompletedAt)}${l.buildStartedAt ? ` (started ${trackerDay(l.buildStartedAt)}${l.buildDays != null ? `, ${l.buildDays} days` : ""})` : ""}` : l.buildStartedAt ? ` · build started ${trackerDay(l.buildStartedAt)}` : ""}
            {" · "}{l.mode === "follow" ? "followed read-only (nothing is written to it)" : l.state === "synced" ? "in sync when last sent" : l.state === "error" ? `last push failed${l.error ? `: ${l.error}` : ""}` : "waiting"}
          </p>
        ); })()}
        {lookups.jira?.links[itemId] && (() => { const l = lookups.jira!.links[itemId]!; return (
          <p className="ip-gh">
            Jira: {l.url ? <a href={l.url} target="_blank" rel="noreferrer">issue {l.issueKey}</a> : `issue ${l.issueKey}`}
            {l.status ? ` · status ${l.status}${l.category ? ` (${JIRA_CATEGORY[l.category]})` : ""}` : ""}
            {row.last_synced ? ` · last synced ${new Date(String(row.last_synced)).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : ""}
            {" · "}{l.mode === "follow" ? "followed read-only (nothing is written to it)" : "Product Velocity owns what the initiative is"}
          </p>
        ); })()}
        </div>
        <div className="ip-actions">
          {controller.canEdit && syncPlatforms(lookups, [row.home_project]).length > 0 && <button type="button" className="btn btn-primary" onClick={() => setPushGithub(true)} title={syncTitle(syncPlatforms(lookups, [row.home_project]))}>{syncLabel(syncPlatforms(lookups, [row.home_project]))}…</button>}
          <span className="ip-spacer" />
          {controller.canDelete(itemId) && <button type="button" className="btn btn-danger-quiet" onClick={() => setConfirmDelete(true)}>Delete…</button>}
        </div>
      </header>

      {gates && <GateStrip source={gates} me={me} frozen={Boolean(lookups.frozen?.includes(itemId))} row={row as never} canEdit={controller.canEdit} onChanged={() => { void controller.refreshFromServer(); }} />}

      <FlaggedFields ctx={ctx} itemId={itemId} />

      {gates && <OutcomeReviewsSection source={gates} row={row as never} canEdit={controller.canEdit} onChanged={() => { void controller.refreshFromServer(); }} />}

      {pushGithub && <GithubPushDialog ids={syncIds} pickedIds={syncIds} onClose={() => setPushGithub(false)} onTakenOver={(c) => controller.recordTakenOver(c)} onDone={() => { void controller.refreshFromServer({ reloadPanels: true }); }} />}
      {confirmDelete && <DeleteDialog controller={controller} ids={[itemId]} onClose={() => setConfirmDelete(false)} onDeleted={() => { if (mode === "peek") onClose?.(); else router.push(backHref); }} />}

      <div role="tablist" aria-label="Item sections" className="ip-tabs">
        {TABS.map((t) => (
          <button
            key={t.id} type="button" role="tab" id={`${titleId}-tab-${t.id}`} aria-selected={tab === t.id} aria-controls={`${titleId}-panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? "ip-tab ip-tab-on" : "ip-tab"} onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const i = TABS.findIndex((x) => x.id === tab);
              const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length]!;
              setTab(next.id);
              requestAnimationFrame(() => document.getElementById(`${titleId}-tab-${next.id}`)?.focus());
            }}
          >{t.label}</button>
        ))}
      </div>

      <div ref={bodyRef} className="ip-body" role="tabpanel" tabIndex={0} id={`${titleId}-panel-${tab}`} aria-labelledby={`${titleId}-tab-${tab}`}>
        {loadError && <p role="alert" className="pf-error">Could not load the lists of this initiative: {loadError}</p>}
        {tab === "overview" && <Overview ctx={ctx} itemId={itemId} />}
        {tab === "spec" && <DocumentsTab itemId={itemId} itemCode={row.item_code} canEdit={controller.canEdit} ctx={ctx} tracker={trackerName} share={trackerShareOf(lookups, itemId, row.home_project, trackerName)} />}
        {tab === "github" && (trackerName === "Jira" ? <JiraTab controller={controller} lookups={lookups} itemId={itemId} /> : <GithubTab controller={controller} lookups={lookups} itemId={itemId} />)}
        {tab === "alignment" && <AlignmentTab key={itemId} controller={controller} itemId={itemId} ctx={ctx} />}
        {tab === "activity" && <ActivityTab controller={controller} lookups={lookups} itemId={itemId} me={me} />}
      </div>
    </aside>
  );
}

const JIRA_CATEGORY = { new: "to do", indeterminate: "in progress", done: "done" } as const;

/** The Jira tab: the issue this initiative follows or owns, what Jira says about it, and who owns what. Status stays Jira's (read only). */
function JiraTab({ controller, lookups, itemId }: { controller: PortfolioController; lookups: Lookups; itemId: string }) {
  useStatus(controller);
  const link = lookups.jira?.links[itemId];
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoMode, setUndoMode] = useState<"push" | "follow" | null>(null);
  const [chosen, setChosen] = useState<{ itemId: string; mode: "push" | "follow" } | null>(null);
  const row = controller.row(itemId) as Record<string, unknown> | undefined;
  // the children of the issue (read only), read apart from the link: a failure here shows a notice and never hides the link
  const [kids, setKids] = useState<JiraTreeRow[] | null>(null);
  const [kidsError, setKidsError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    controller.jiraTree(itemId).then((r) => { if (!cancelled) { setKids(r); setKidsError(null); } }, (e: Error) => { if (!cancelled) setKidsError(e.message); });
    return () => { cancelled = true; };
  }, [controller, itemId, controller.status.version]);
  const total = row?.issues_total == null ? null : Number(row.issues_total);
  const closed = row?.issues_closed == null ? 0 : Number(row.issues_closed);
  const changeOwner = async (mode: "push" | "follow", undo = false) => {
    setBusy(true);
    const r = await controller.setLinkMode(itemId, mode, "jira");
    setBusy(false);
    if (!r.ok) { setMessage(r.error); return; }
    setChosen({ itemId, mode });
    setUndoMode(undo ? null : r.before);
    setMessage(undo ? "Put back as it was." : mode === "push" ? "Product Velocity now owns this initiative. Nothing was written to Jira: press Sync with Jira to see what would be sent." : "This initiative is read only again. Nothing is sent to Jira.");
  };
  if (!link) {
    const projectId = String(row?.home_project);
    const readOnlyProject = lookups.trackers?.jiraReadOnly?.includes(projectId) === true;
    return (
      <div className="ip-empty">
        <h3>Jira</h3>
        {lookups.trackers?.projectTracker[projectId] === "jira" && (
          <PanelSection title="Jira epics" summary="Keys you list here are checked with Jira">
            <JiraEpicsGrid controller={controller} itemId={itemId} readOnly={readOnlyProject} tree={kids} treeError={kidsError} total={readOnlyProject ? total : null} closed={closed} hideHeading />
          </PanelSection>
        )}
        {!readOnlyProject && <p className="muted">No Jira issue is linked to this initiative yet. Press Sync with Jira (in the grid or above) to create one from this initiative after a preview and your confirmation. Epics and tasks are created in Jira, and their status comes back here.</p>}
      </div>
    );
  }
  const mode = chosen?.itemId === itemId ? chosen.mode : link.mode;
  const epicCount = kids ? kids.filter((k) => k.level === 1).length : null;
  const childCount = kids ? kids.filter((k) => k.level === 2).length : null;
  const doneLine = total != null ? `${closed} of ${total} ${total === 1 ? "issue" : "issues"} done` : null;
  return (
    <div className="ip-github">
      <PanelBlock n={1} tone="tint" title="Jira link" note={link.status ? `Jira status: ${link.status}${link.category ? ` (${JIRA_CATEGORY[link.category]})` : ""}` : undefined}>
        <p>
          {link.url ? <a href={link.url} target="_blank" rel="noreferrer">Issue {link.issueKey}</a> : `Issue ${link.issueKey}`}
          {row?.status ? <> · Build Status: {String(row.status)}</> : null}
          {link.buildCompletedAt ? ` · Build completed ${trackerDay(link.buildCompletedAt)}${link.buildStartedAt ? ` (started ${trackerDay(link.buildStartedAt)}${link.buildDays != null ? `, ${link.buildDays} days` : ""})` : ""}` : link.buildStartedAt ? ` · Build started ${trackerDay(link.buildStartedAt)}` : ""}
        </p>
        {message && <p role="status" className="notice">{message}</p>}
        <OwnerRow
          tracker="Jira" mode={mode} canEdit={controller.canEdit} busy={busy} undoMode={undoMode} onChange={(m) => void changeOwner(m)} onUndo={(m) => void changeOwner(m, true)}
          explanation={mode === "push" ? "Product Velocity owns what this initiative is (name and description). Changes go to Jira when you sync and confirm. Status stays Jira's." : "Read only. This initiative follows the issue; nothing is sent to Jira."}
        />
      </PanelBlock>
      <PanelBlock n={2} title="Delivery at a glance" note="Read only, from Jira">
        <Tiles label="Delivery from Jira" items={[
          { label: "Epics", value: epicCount ?? "…" },
          { label: "Child issues", value: childCount ?? "…" },
          { label: "Issues done", value: total != null ? `${closed} of ${total}` : "—" },
        ]} />
        {doneLine && <p className="muted">{doneLine} (counted at the lowest level; a done issue means the build is progressing, not that the initiative is complete).</p>}
      </PanelBlock>
      <div className="ip-block-head ip-all-head"><span className="ip-badge" aria-hidden="true">3</span><h3>Details</h3></div>
      {mode === "push" ? (
        <PanelSection title="Jira epics" summary={epicCount != null ? `${epicCount} ${epicCount === 1 ? "epic" : "epics"} · ${childCount ?? 0} child ${childCount === 1 ? "issue" : "issues"}` : "Loading…"}>
          <JiraEpicsGrid controller={controller} itemId={itemId} tree={kids} treeError={kidsError} hideHeading hideCounts />
        </PanelSection>
      ) : (
        <PanelSection title={`Issues under ${link.issueKey}`} summary={kids ? `${kids.length} ${kids.length === 1 ? "issue" : "issues"} read` : "Loading…"}>
          {kidsError && <p role="alert" className="pf-error">Could not load the issues: {kidsError}</p>}
          {!kidsError && !kids && <p role="status" className="muted">Loading the issues…</p>}
          {kids && kids.some((k) => k.fromList) && <p className="muted">These issues come from the last list read of the Jira project. The full read of the children of this issue did not complete; press Sync with Jira to try again. Assignees are not shown until it does.</p>}
          {kids && (
            <table className="table ip-gh" aria-label={`Issues under ${link.issueKey}`}>
              <thead><tr>{["Issue", "Title", "Type", "Status", "Assignee"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {kids.length === 0 && <tr><td colSpan={5} className="muted">No child issues read yet. Epics, features and tasks are created in Jira as children of this issue; they appear here after the next Sync with Jira and in the daily check.</td></tr>}
                {kids.map((k) => (
                  <tr key={k.key} className={k.level === 2 ? "ip-gh-task" : "ip-gh-epic"}>
                    <td className="mono">{k.level === 2 ? "↳ " : ""}{k.url ? <a href={k.url} target="_blank" rel="noreferrer">{k.key}</a> : k.key}</td>
                    <td>{k.title}</td>
                    <td>{k.type ?? <span className="muted">—</span>}</td>
                    <td>{k.status ?? <span className="muted">—</span>}{k.category ? <> <span className="muted">({JIRA_CATEGORY[k.category]})</span></> : null}</td>
                    <td>{k.assignee ?? <span className="muted">Unassigned</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted">Read only: change issues in Jira. This list is read when you press Sync with Jira, and every day.</p>
        </PanelSection>
      )}
      <PanelSection title="How this works" summary="What stays Jira's">
        <p className="muted">Build Status follows the Jira status category and is read only here. For an issue above Epic (a Jira Initiative) it follows its epics instead, and those epics can be in other Jira projects. Initiative Status is never set from Jira. Epics and tasks live in Jira.</p>
      </PanelSection>
    </div>
  );
}

/** The tracking issue's epics with the tasks nested under each, read-only: engineers change them in GitHub. */
function GithubTab({ controller, lookups, itemId }: { controller: PortfolioController; lookups: Lookups; itemId: string }) {
  useStatus(controller);
  const link = lookups.github?.links[itemId];
  const [rows, setRows] = useState<IssueTreeRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoMode, setUndoMode] = useState<"push" | "follow" | null>(null);
  // what the person just chose, for this initiative (the link in the lookups may be a copy)
  const [chosen, setChosen] = useState<{ itemId: string; mode: "push" | "follow" } | null>(null);
  const row = controller.row(itemId) as Record<string, unknown> | undefined;
  const status = row?.breakdown_status ? String(row.breakdown_status) : null;
  const total = row?.issues_total == null ? null : Number(row.issues_total);
  const closed = row?.issues_closed == null ? 0 : Number(row.issues_closed);
  const planned = row?.planned_scope == null ? null : Number(row.planned_scope);
  const added = row?.scope_added == null ? null : Number(row.scope_added);
  const complete = status === "Complete";

  useEffect(() => {
    let cancelled = false;
    controller.issueTree(itemId).then((r) => { if (!cancelled) { setRows(r); setError(null); } }, (e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [controller, itemId, controller.status.version]);

  /** Takes ownership or hands it back. Writes nothing to GitHub; the next Sync shows what would be sent. `undo` puts the previous mode back. */
  const changeOwner = async (mode: "push" | "follow", undo = false) => {
    setBusy(true);
    const r = await controller.setLinkMode(itemId, mode);
    setBusy(false);
    if (!r.ok) { setMessage(r.error); return; }
    setChosen({ itemId, mode });
    setUndoMode(undo ? null : r.before);
    setMessage(undo ? "Put back as it was." : mode === "push" ? "Product Velocity now owns this initiative. Nothing was written to GitHub: press Sync with GitHub to see what would be sent." : "This initiative is read only again. Nothing is sent to GitHub.");
  };

  if (!link?.number) {
    return (
      <div className="ip-empty">
        <h3>GitHub</h3>
        <p className="muted">No GitHub issue is linked to this initiative yet. Push it to GitHub from the grid (Update GitHub…) and its epics and tasks will appear here as engineers add them.</p>
      </div>
    );
  }
  if (error) return <p role="alert" className="pf-error">Could not load the issues: {error}</p>;
  if (!rows) return <p role="status" className="muted">Loading the issues…</p>;
  const mode = chosen?.itemId === itemId ? chosen.mode : link.mode;
  const epics = rows.filter((r) => r.level === 1);
  const tasksOf = (e: IssueTreeRow) => rows.filter((r) => r.level === 2 && r.parentNumber === e.number);
  const stateText = (r: IssueTreeRow) => (r.state === "open" ? "Open" : r.stateReason === "not_planned" ? "Closed (not planned)" : "Closed (completed)");
  const progress = (list: IssueTreeRow[]) => { const live = list.filter((t) => !(t.state === "closed" && t.stateReason === "not_planned")); return `${live.filter((t) => t.state === "closed").length} of ${live.length} closed`; };
  const counts = new Map<number | null, number>();
  for (const r of rows) counts.set(r.parentNumber, (counts.get(r.parentNumber) ?? 0) + 1);
  const nearLimit = [...counts.values()].some((c) => c >= 90);
  const line = (r: IssueTreeRow) => (
    <tr key={`${r.repo}#${r.number}`} className={r.level === 2 ? "ip-gh-task" : "ip-gh-epic"}>
      <td className="mono">{r.level === 2 ? "↳ " : ""}<a href={`https://github.com/${r.repo}/issues/${r.number}`} target="_blank" rel="noreferrer">#{r.number}</a> <span className="muted">{r.repo.split("/")[1]}</span></td>
      <td>{r.title}</td>
      <td>{stateText(r)}</td>
      <td>{r.assignees.length ? r.assignees.join(", ") : <span className="muted">Unassigned</span>}</td>
      <td>{r.createdBy === "app" ? "Product Velocity" : r.createdBy === "claude" ? "Claude" : "Engineer"}</td>
    </tr>
  );
  const tasksAll = rows.filter((r) => r.level === 2);
  return (
    <div className="ip-github">
      <PanelBlock n={1} tone="tint" title="GitHub link" note={`Breakdown: ${status ?? "not started"}`}>
        <p>
          <a href={link.url ?? undefined} target="_blank" rel="noreferrer">Issue #{link.number}</a>
          {total != null && <> · {closed} of {total} {total === 1 ? "task" : "tasks"} closed{complete ? "" : " (provisional until the breakdown is complete)"}</>}
          {complete && planned != null && <> · Planned scope {planned}{added ? `, ${added} added since` : ""}</>}
        </p>
        {nearLimit && <p role="status" className="notice">A parent issue is close to GitHub&apos;s limit of 100 sub-issues. Group the work under more epics.</p>}
        {message && <p role="status" className="notice">{message}</p>}
        <OwnerRow
          tracker="GitHub" mode={mode} canEdit={controller.canEdit} busy={busy} undoMode={undoMode} onChange={(m) => void changeOwner(m)} onUndo={(m) => void changeOwner(m, true)}
          explanation={mode === "push" ? "Product Velocity owns what this initiative is (name, summary, description, hypothesis). Changes go to GitHub when you sync and confirm. Status and progress stay GitHub's." : "Read only. This initiative follows the issue; nothing is sent to GitHub."}
        />
        {controller.canEdit && !complete && status !== null && (
          <p>
            <button type="button" className="btn" onClick={async () => { const r = await controller.completeBreakdown(itemId); setMessage(r.ok ? "Breakdown marked complete. Planned scope is now fixed; later additions count as scope added." : r.error); }}>Mark breakdown complete</button>{" "}
            <span className="muted">Engineers write the epics and tasks in GitHub; mark it complete when they are done.</span>
          </p>
        )}
      </PanelBlock>
      <PanelBlock n={2} title="Delivery at a glance" note="Read only, from GitHub">
        <Tiles label="Delivery from GitHub" items={[
          { label: "Epics", value: epics.length },
          { label: "Tasks", value: tasksAll.length },
          { label: "Tasks closed", value: total != null ? `${closed} of ${total}` : progress(tasksAll) },
          ...(complete && planned != null ? [{ label: "Planned scope", value: planned }] : []),
        ]} />
      </PanelBlock>
      <div className="ip-block-head ip-all-head"><span className="ip-badge" aria-hidden="true">3</span><h3>Details</h3></div>
      <PanelSection title="Epics and tasks" summary={`${epics.length} ${epics.length === 1 ? "epic" : "epics"} · ${tasksAll.length} ${tasksAll.length === 1 ? "task" : "tasks"}`}>
        <table className="table ip-gh" aria-label="Epics and tasks">
          <thead><tr>{["Issue", "Title", "State", "Assignee", "Created by"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {epics.length === 0 && <tr><td colSpan={5} className="muted">No epics yet. Engineers add them as sub-issues of the tracking issue in GitHub.</td></tr>}
            {epics.map((e) => {
              const tasks = tasksOf(e);
              return [line(e), tasks.length > 0 && <tr key={`${e.number}-p`} className="ip-gh-sum"><td /><td colSpan={4} className="muted">{progress(tasks)}</td></tr>, ...tasks.map(line)];
            })}
          </tbody>
        </table>
        <p className="muted">Read-only: change epics and tasks in GitHub. This list updates when GitHub reports a change, and every day.</p>
      </PanelSection>
    </div>
  );
}

// ------------------------------------------------------------------ activity
const OWN_VIA = new Set(["UI", "API", "MCP", "import"]);
function ActivityTab({ controller, lookups, itemId, me }: { controller: PortfolioController; lookups: Lookups; itemId: string; me: string | null }) {
  useStatus(controller);
  const [rows, setRows] = useState<ActivityRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [via, setVia] = useState("");
  const [whoId, setWhoId] = useState("");
  const version = controller.status.version;
  const pending = controller.status.pending;

  useEffect(() => {
    if (pending > 0) return; // read again once the saves have finished, so the log includes them
    let cancelled = false;
    controller.activity(itemId).then((r) => { if (!cancelled) { setRows(r); setError(null); } }, (e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [controller, itemId, reload, pending, version]);

  const events = useMemo(() => (rows ? activityEvents(rows) : []), [rows]);
  const row = controller.row(itemId);
  const whoLabel = (id: string | null) => (id ? peopleOf(lookups).find((p) => p.userId === id || p.id === id)?.name ?? lookups.members.find((m) => m.user_id === id)?.email ?? "someone" : "the system");
  // Jira's own history names the person behind a tracker change to Build Status (the same read the Changes report makes)
  const [jira, setJira] = useState<{ records: JiraStatusRecord[]; issueKey: string | null; children: string[] } | null>(null);
  const trackerBuild = useMemo(() => events.filter((e) => e.field === "status" && !OWN_VIA.has(e.via)), [events]);
  const oldestTracker = trackerBuild.length ? trackerBuild[trackerBuild.length - 1]!.at : null;
  useEffect(() => {
    if (!oldestTracker) return;
    let live = true;
    controller.jiraStatusHistory(itemId, oldestTracker).then((h) => { if (live) setJira(h); }, () => { if (live) setJira(null); });
    return () => { live = false; };
  }, [controller, itemId, oldestTracker]);
  const jiraName = useMemo(() => {
    const m = new Map<number, string>();
    if (!jira) return m;
    const builds = events.filter((e) => e.field === "status");
    builds.forEach((e, i) => {
      if (OWN_VIA.has(e.via)) return;
      const n = jiraActorOf(jira.records, jira, { at: e.at, to: e.new == null ? null : String(e.new) }, builds[i + 1]?.at ?? "");
      if (n) m.set(e.id, n);
    });
    return m;
  }, [events, jira]);
  const trackerName = lookups.jira?.links[itemId] ? "Jira" : lookups.github?.links[itemId] ? "GitHub" : null;
  const fmt = (e: ActivityEvent, v: unknown) => {
    const f = FIELD_BY_KEY[e.field];
    if (v === null || v === undefined || v === "") return "empty";
    if (e.field === "last_edited_by") return whoLabel(String(v));
    return f ? formatField(f, v, { today: controller.todayDate(), people: peopleOf(lookups), projects: lookups.projects }) || String(v) : String(v);
  };
  /** Status changes read as pills, the same words and colours as the header. */
  const val = (e: ActivityEvent, v: unknown): React.ReactNode => {
    const t = fmt(e, v);
    return (PILL_FIELDS.has(e.field) || e.field === "health") && t !== "empty" ? <StatusPill value={t} tone={toneFor(e.field, t)} /> : t;
  };
  if (error) return <p role="alert" className="pf-error">Could not load the activity: {error}</p>;
  if (!rows) return <p role="status" className="muted">Loading the activity…</p>;
  const sources = activitySources(events);
  const people = [...new Set(events.map((e) => e.actorId ?? "system"))];
  const filtered = filterActivity(events, { via, actorId: whoId });
  const days = groupActivityByDay(filtered, controller.todayDate());
  return (
    <div className="ip-activity">
      <PanelBlock n={1} tone="tint" title="Find a change" note={`${filtered.length} of ${events.length} ${events.length === 1 ? "change" : "changes"}`}>
        <div className="ip-chips" role="group" aria-label="Where the change came from">
          <button type="button" className="ip-chip" aria-pressed={via === ""} onClick={() => setVia("")}>All</button>
          {sources.map((v) => <button key={v} type="button" className="ip-chip" aria-pressed={via === v} onClick={() => setVia(via === v ? "" : v)}>{v}</button>)}
          <label className="ip-who">
            <span className="visually-hidden">Who made the change</span>
            <select value={whoId} onChange={(e) => setWhoId(e.target.value)} aria-label="Who made the change">
              <option value="">Everyone</option>
              {people.map((id) => <option key={id} value={id}>{id === "system" ? "The system" : whoLabel(id)}</option>)}
            </select>
          </label>
        </div>
        <p className="muted">Every change to this initiative, with who made it and where it came from. You can undo your own changes to a field while the field still has the value you set.</p>
        {message && <p role="status" className="notice">{message}</p>}
      </PanelBlock>
      <div className="ip-block-head ip-all-head"><span className="ip-badge" aria-hidden="true">2</span><h3>Timeline</h3></div>
      {events.length === 0 && <p className="muted">Nothing has changed yet.</p>}
      {events.length > 0 && filtered.length === 0 && <p className="muted">No change matches.</p>}
      {days.map((d) => (
        <PanelSection key={d.key} title={d.label} summary={[...new Set(d.events.map((e) => e.label))].slice(0, 3).join(", ")} filled={undefined} of={undefined}>
          <ol className="ip-log">
            {groupBursts(d.events).map((b) => {
              const named = b.events.map((e) => jiraName.get(e.id)).find(Boolean) ?? null;
              const own = OWN_VIA.has(b.via);
              const who = b.actorId ? whoLabel(b.actorId) : named ?? (own || !trackerName ? "the system" : `${trackerName} sync`);
              const via = !own && trackerName && b.via !== "GitHub webhook" ? trackerName : b.via;
              const line = (e: ActivityEvent) => {
                const undo = canUndoActivity(e, me, row ? (row as Record<string, unknown>)[e.field] : null);
                return (
                  <p key={e.id}>
                    <strong>{e.label}</strong>{" "}
                    {e.field === "deleted_at" ? null : e.kind === "changed" ? <>changed from {val(e, e.old)} {e.field === "status" || PILL_FIELDS.has(e.field) || e.field === "health" ? "→" : "to"} {val(e, e.new)}</> : e.kind === "added" ? <>added {e.detail}</> : <>removed {e.detail}</>}
                    {undo.ok && controller.canEdit && (EDITABLE_FIELDS.includes(e.field) || e.field === "effort_by_skill") && (
                      <>
                        {" · "}
                        <button type="button" className="link-button" aria-label={`Undo the change to ${e.label}`} onClick={() => {
                          const r = controller.restoreValue(itemId, e.field, e.new, e.old);
                          setMessage(r.ok ? `Put ${e.label} back to ${fmt(e, e.old)}.` : r.error);
                          setReload((n) => n + 1);
                        }}>Undo</button>
                      </>
                    )}
                  </p>
                );
              };
              return (
                <li key={b.key}>
                  {b.events.map(line)}
                  {b.system.length > 0 && (
                    <details className="ip-burst-more">
                      <summary className="muted">+{b.system.length} system {b.system.length === 1 ? "field" : "fields"}</summary>
                      {b.system.map((e) => <p key={e.id} className="muted">{e.label} changed from {fmt(e, e.old)} to {fmt(e, e.new)}</p>)}
                    </details>
                  )}
                  <p className="muted">
                    {who} · {via} · <time dateTime={b.at}>{new Date(b.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time>
                  </p>
                </li>
              );
            })}
          </ol>
        </PanelSection>
      ))}
    </div>
  );
}
