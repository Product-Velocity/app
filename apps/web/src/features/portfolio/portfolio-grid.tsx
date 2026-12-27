"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ClientSideRowModelApiModule, ClientSideRowModelModule, CellApiModule, CellStyleModule, ColumnApiModule, CustomEditorModule,
  EventApiModule, ModuleRegistry, RowApiModule, RowSelectionModule, ScrollApiModule, TextEditorModule, type CellClickedEvent, type CellDoubleClickedEvent, type CellFocusedEvent, type CellKeyDownEvent, type ColumnMovedEvent, type ColumnResizedEvent, type GridApi,
} from "ag-grid-community";
import { AgGridReact, type CustomCellRendererProps } from "ag-grid-react";
import {
  buildGroupedRows, CORE_COLUMN_KEYS, effectiveSort, FIELD_BY_KEY, flagsOfRow, openGateOf, resolveFlagAction, type OutcomeReview, type GateId, isOpenableUrl, VISIBLE_FIELDS, groupPickerSections, groupSummary, matchesFilters, matchesSearch, refKey, sanitizeView, sortRows, sortSummary, type EditableField, type Filter, type GroupRow, type SortDef, type ViewDef,
} from "@pv/domain";
import { useWorkspace } from "../workspace/provider";
import { setQueryParam, useScope } from "../workspace/scope";
import { buildColumns, isEditableColumn, isReadOnlyColumn, type GridContext } from "./columns";
import { syncLabel, syncPlatforms, syncTitle } from "./sync-label";
import { ColumnsPanel } from "./columns-panel";
import { FoldAllButton } from "./fold-all-button";
import { trackerWords } from "./tracker-words";
import { isIssueRow, issueInfoOf, issueRowsOf, issuesKey, issueTypeCounts, withIssueRows, type IssueFilter, type IssueRow } from "./issue-rows";
import type { ReportChildren } from "./export-xlsx-children";
import { FilterPanel } from "./filter-panel";
import { Popover } from "./popover";
import { ItemPanel } from "./item-panel";
import { baseDef, baseParam, parseBase, sameView, type BaseView } from "./grid-view";
import { CommandPalette } from "./command-palette";
import type { Command } from "./palette";
import { GroupMenu, summarize } from "./view-controls";
import { baseToRef, useViews, ViewBar } from "./view-bar";
import { downloadCsv, selectionToCsv } from "./export-selection";
import { downloadBlob, selectionToXlsx } from "./export-xlsx";
import { selectionToXlsxWithChildren } from "./export-xlsx-children";
import { BulkBar } from "./bulk-bar";
import { DeleteDialog } from "./delete-dialog";
import { GithubPushDialog } from "./github-push-dialog";
import type { NewItemsConfig } from "./new-items";
import type { GateSource } from "../gates/gate-source";
import { GATE_ACTION_EVENT, type GateActionKind } from "../gates/gate-actions";
import { RequestGateDialog } from "../gates/gate-dialogs";
import { agoLabel, latestTime } from "./last-sync";
import { ImportDialog } from "./import-dialog";
import { QuickAddBar } from "./quick-add-bar";
import { OverflowBar, type OverflowItem } from "@/components/overflow-bar";
import { useUxHref, useUxVersion } from "@/components/ux-version";
import type { PortfolioController } from "./controller";
import { statusTone } from "../../components/status-tone";
import { DEFAULT_COL_DEF, GRID_THEME, GroupRowRenderer, isGroup } from "./grid-kit";
import { StatusAlerts, StatusInline, useStatus } from "./status-strip";
import type { GridItem, Lookups } from "./types";
import { PageHeader } from "@/components/page-header";
import { personName } from "./people";

ModuleRegistry.registerModules([
  ClientSideRowModelModule, ClientSideRowModelApiModule, TextEditorModule, CustomEditorModule, CellStyleModule,
  ColumnApiModule, CellApiModule, RowApiModule, EventApiModule, ScrollApiModule, RowSelectionModule,
]);


type GridProps = {
  controller: PortfolioController;
  lookups: Lookups;
  /** The view to start from when the address does not say. */
  initialBase?: BaseView;
  renderAllColumns?: boolean;
  /** Signed-in person, for "me" in filters. */
  me?: string | null;
  /** The first step of Sync with GitHub: issues that are new in the tracker. */
  newItems?: NewItemsConfig | NewItemsConfig[];
  /** Page title and other server-rendered pieces of the page head. */
  headLeft?: ReactNode;
  headRight?: ReactNode;
  /** Decision gates: Request gate, Decide and Change phase in the bulk bar and the panel. */
  gates?: GateSource;
};


/**
 * A tracker issue under its initiative (Show issues), lined up with the grid's own columns so it reads as a child of the initiative above:
 * the key sits under the Initiative ID column, the type and title under the Initiative Name column behind a branch line, and the status and the assignee
 * follow in the columns after it. The positions are read from the grid, and drawn again when a column is resized, moved, locked or hidden.
 */
function IssueRowRenderer({ data, api }: { data: IssueRow; api: GridApi }) {
  const ux = useUxVersion();
  const [, redraw] = useState(0);
  useEffect(() => {
    const again = () => redraw((n) => n + 1);
    const events = ["columnResized", "columnMoved", "columnPinned", "columnVisible", "displayedColumnsChanged"] as const;
    for (const e of events) api.addEventListener(e, again);
    return () => { for (const e of events) api.removeEventListener(e, again); };
  }, [api]);
  const c = data.child;
  const idCol = api.getColumn("item_code"), nameCol = api.getColumn("initiative_name");
  const idLeft = idCol?.getLeft() ?? 120, nameLeft = nameCol?.getLeft() ?? 240, nameWidth = nameCol?.getActualWidth() ?? 320;
  const indent = data.depth * 18;
  const after = nameLeft + nameWidth + 8;
  if (ux === "v2") {
    const keyOffset = data.depth * 6;
    return (
      <div className="issue-row" data-last={data.last} data-depth={data.depth} data-issue-type={c.type.toLowerCase()} role="gridcell">
        {data.trunkDepths.map((d) => (
          <span key={d} className="issue-trunk" aria-hidden="true" style={{ left: nameLeft + 10 + d * 18 }} />
        ))}
        <span className="issue-branch" data-stop-half={data.branchStopsHalf ? "true" : undefined} aria-hidden="true" style={{ left: nameLeft + 10 + indent }} />
        <span className="issue-cell" style={{ left: idLeft + 8 + keyOffset, maxWidth: Math.max(54, nameLeft - idLeft - 12 - keyOffset) }}>
          {c.url && isOpenableUrl(c.url) ? <a className="issue-key" href={c.url} target="_blank" rel="noopener noreferrer">{c.key}</a> : <span className="issue-key">{c.key}</span>}
        </span>
        <span className="issue-cell issue-main" style={{ left: nameLeft + 26 + indent, width: Math.max(80, nameWidth - 34 - indent) }} title={`${c.type}: ${c.title}`}>
          <span className="issue-type">{c.type}</span>
          <span className="issue-title">{c.title}</span>
        </span>
        {c.status && <span className="issue-cell issue-status" data-group={c.group || undefined} style={{ left: after, width: 116 }}>{c.status}</span>}
        {c.assignee && <span className="issue-cell issue-assignee" style={{ left: after + 124 }}>{c.assignee}</span>}
      </div>
    );
  }
  return (
    <div className="issue-row" data-last={data.last} data-depth={data.depth} role="gridcell">
      <span className="issue-branch" aria-hidden="true" style={{ left: nameLeft + 8 + indent }} />
      <span className="issue-cell" style={{ left: idLeft + 8, maxWidth: Math.max(60, nameLeft - idLeft - 12) }}>
        {c.url && isOpenableUrl(c.url) ? <a className="issue-key" href={c.url} target="_blank" rel="noopener noreferrer">{c.key}</a> : <span className="issue-key">{c.key}</span>}
      </span>
      <span className="issue-cell issue-main" style={{ left: nameLeft + 26 + indent, width: Math.max(80, nameWidth - 34 - indent) }} title={`${c.type}: ${c.title}`}>
        <span className="issue-type">{c.type}</span>
        <span className="issue-title">{c.title}</span>
      </span>
      {c.status && <span className="issue-cell issue-status" data-group={c.group || undefined} style={{ left: after, width: 112 }}>{c.status}</span>}
      {c.assignee && <span className="issue-cell issue-assignee" style={{ left: after + 120 }}>{c.assignee}</span>}
    </div>
  );
}

function FullWidthRenderer(p: CustomCellRendererProps<GroupRow | IssueRow>) {
  return isIssueRow(p.data) ? <IssueRowRenderer data={p.data} api={p.api} /> : <GroupRowRenderer {...(p as CustomCellRendererProps<GroupRow>)} />;
}

const getRowId = (p: { data: { id: string } }) => p.data.id;
/** Group headers and tracker issue rows are not initiatives: they span the grid, cannot be selected and are skipped by the keyboard shortcuts. */
const isExtraRow = (r: unknown) => isGroup(r) || isIssueRow(r);
/** The health colour on the left edge of a row, as on a card and a Gantt bar; the health word stays in its column. */
const rowEdge = (p: { data?: unknown }) => {
  const h = p.data && !isExtraRow(p.data) && typeof (p.data as { health?: unknown }).health === "string" ? String((p.data as { health: string }).health) : "";
  return h ? `row-edge row-edge-${statusTone(h)}` : undefined;
};
const isFullWidthRow = (p: { rowNode: { data?: unknown } }) => isExtraRow(p.rowNode.data);
const ROW_SELECTION = { mode: "multiRow", checkboxes: true, headerCheckbox: true, enableClickSelection: false, isRowSelectable: (n: { data?: unknown }) => !isExtraRow(n.data) } as const;
const SELECTION_COLUMN = { pinned: "left", width: 46, suppressHeaderMenuButton: true } as const;

const PRIORITISATION: BaseView = { kind: "builtin", name: "Prioritisation" };

export function PortfolioGrid({ controller, lookups, initialBase = PRIORITISATION, renderAllColumns = false, me = null, newItems, headLeft, headRight, gates }: GridProps) {
  const ux = useUxVersion();
  const uxHref = useUxHref();
  const router = useRouter();
  const params = useSearchParams();
  const compactToolbar = useSyncExternalStore(
    useCallback((cb: () => void) => {
      if (ux !== "v2" || typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const mq = window.matchMedia("(max-width: 1240px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    }, [ux]),
    () => (ux === "v2" && typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 1240px)").matches : false),
    () => false,
  );
  const { views, defaults, scopes, projects, ready, isDemo, canAdmin: canAdminPeople } = useWorkspace();
  const scope = useScope();
  const apiRef = useRef<GridApi<GridItem> | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const quickAddRef = useRef<HTMLInputElement | null>(null);
  const [contextProject, setContextProject] = useState<string | null>(null);
  const [selected, setSelected] = useState<GridItem[]>([]);
  const [githubIds, setGithubIds] = useState<string[] | null>(null); // the "Sync with GitHub" dialog is open for these items
  const [pickedForSync, setPickedForSync] = useState<string[]>([]); // the rows that were selected when it was opened
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null); // the delete confirmation is open for these items
  // closing the dialog puts the keyboard focus back on the grid, so Ctrl+Z (undo the delete) works at once
  const closeDelete = () => {
    setDeleteIds(null);
    const focusFirst = () => {
      const api = apiRef.current;
      const first = api?.getFirstDisplayedRowIndex();
      if (api && first !== undefined && first >= 0) api.setFocusedCell(first, "initiative_name");
    };
    requestAnimationFrame(focusFirst);
    // the bulk bar goes away when the selection clears and the grid resizes: once more after that has settled, if the focus was lost
    setTimeout(() => { if (!apiRef.current?.getFocusedCell()) focusFirst(); }, 200);
  };
  const [importText, setImportText] = useState<string | null>(null);
  const status = useStatus(controller);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const headRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const footRef = useRef<HTMLParagraphElement | null>(null);
  const [gridHeight, setGridHeight] = useState<number | null>(null);
  // the item panel beside the grid: which item, kept in the address as ?item=R-12 so a refresh or a shared link opens it
  const [peekId, setPeekId] = useState<string | null>(() => {
    const code = params.get("item");
    return code ? controller.rows.find((r) => r.item_code === code)?.id ?? null : null;
  });
  // The item the panel shows, kept in step with the state straight away: keys pressed faster than a render (holding J, J J K, or the first
  // J right after the panel opens) count from here, not from the item of the last render.
  const peekNow = useRef<string | null>(peekId);
  useEffect(() => { peekNow.current = peekId; }, [peekId]);
  const openPeek = useCallback((id: string | null) => {
    peekNow.current = id;
    setPeekId(id);
    setQueryParam("item", id ? controller.row(id)?.item_code ?? null : null);
  }, [controller]);

  // The grid fills the page below it: a taller window gives a taller grid, and it follows window resizes
  // and changes in the bars above it (notices, quick-add hints, columns picker).
  useEffect(() => {
    const fit = () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      const foot = footRef.current?.offsetHeight ?? 0;
      setGridHeight(Math.max(360, Math.floor(window.innerHeight - top - foot - 36)));
    };
    fit();
    window.addEventListener("resize", fit);
    const ro = new ResizeObserver(fit);
    for (const child of Array.from(cardRef.current?.children ?? [])) if (child !== wrapRef.current && !child.classList.contains("grid-split")) ro.observe(child);
    if (headRef.current) ro.observe(headRef.current);
    return () => { window.removeEventListener("resize", fit); ro.disconnect(); };
  }, []);
  // ---- the view: where it started (a default view, all columns or a saved view), plus changes made since
  const [base, setBase] = useState<BaseView>(() => parseBase(params.get("view"), initialBase));
  // What you change is kept while you move between views: filters, grouping and sort stay until you remove them; column changes stay with the view
  // they were made in. Nothing is saved until you choose to, from the views menu. Opening a view that stores its own filters, grouping or sort uses them.
  type Shared = { filters?: Filter[]; groupBy?: string | null; thenBy?: string | null; showIssues?: boolean; issueTypes?: string[]; hideDoneIssues?: boolean; sort?: ViewDef["sort"] };
  const [shared, setShared] = useState<Shared>({});
  const [colOverrides, setColOverrides] = useState<Record<string, { columns: string[]; pinned: string[]; widths?: Record<string, number> }>>({});
  const viewKey = refKey(baseToRef(base));
  const savedDef = useMemo(() => baseDef(base, views, defaults), [base, views, defaults]);
  const baseMissing = base.kind === "saved" && savedDef === null && ready; // a deleted view, or someone else's private view (the database never returns it), falls back
  const bDef = useMemo(() => savedDef ?? baseDef(PRIORITISATION, [], defaults)!, [savedDef, defaults]);
  const co = colOverrides[viewKey];
  const def = useMemo(
    () => sanitizeView({
      ...bDef,
      ...(co ? { columns: co.columns, pinned: co.pinned, widths: co.widths } : {}),
      ...(shared.filters !== undefined ? { filters: shared.filters } : {}),
      ...("groupBy" in shared ? { groupBy: shared.groupBy, thenBy: shared.thenBy, showIssues: shared.showIssues, issueTypes: shared.issueTypes, hideDoneIssues: shared.hideDoneIssues } : {}),
      ...("sort" in shared ? { sort: shared.sort } : {}),
    }),
    [bDef, co, shared],
  );
  const dirty = !sameView(def, bDef);
  const shownSort = effectiveSort(def); // a saved sort on a column the view does not show falls back to the default order, quietly
  const openBaseRaw = (b: BaseView) => {
    const target = baseDef(b, views, defaults);
    if (target) setShared((p) => { const n = { ...p }; if (target.filters.length > 0) delete n.filters; if (target.groupBy || target.showIssues) { delete n.groupBy; delete n.thenBy; delete n.showIssues; delete n.issueTypes; delete n.hideDoneIssues; } if (target.sort) delete n.sort; return n; });
    setBase(b);
    setQueryParam("view", baseParam(b));
  };
  const changeDef = (patch: Partial<ViewDef>) => {
    const next = sanitizeView({ ...def, ...patch });
    setShared((p) => ({ ...p, ...("filters" in patch ? { filters: next.filters } : {}), ...("groupBy" in patch || "thenBy" in patch || "showIssues" in patch || "issueTypes" in patch || "hideDoneIssues" in patch ? { groupBy: next.groupBy, thenBy: next.thenBy ?? null, showIssues: next.showIssues === true, issueTypes: next.issueTypes, hideDoneIssues: next.hideDoneIssues === true } : {}), ...("sort" in patch ? { sort: next.sort ?? [] } : {}) }));
    if ("columns" in patch || "pinned" in patch || "widths" in patch) setColOverrides((p) => ({ ...p, [viewKey]: { columns: next.columns, pinned: next.pinned ?? [], widths: next.widths } }));
  };
  const clearColumns = () => setColOverrides((p) => { const n = { ...p }; delete n[viewKey]; return n; });
  const resetChanges = () => { setShared({}); clearColumns(); };
  const visible = useMemo(() => new Set(def.columns), [def.columns]);
  const changeColumns = (columns: string[], pinned: string[], sort: SortDef[]) => changeDef({ columns, pinned, sort });
  const pinnedSet = useMemo(() => new Set(def.pinned ?? []), [def.pinned]);
  const viewsApi = useViews({
    surface: "grid", base, def, bDef, dirty, openBase: openBaseRaw, discard: clearColumns, reset: resetChanges,
  });

  // ---- what rows show: scope, search, filters, grouping
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set()); // rows just added stay visible even if a filter would hide them
  const [tick, setTick] = useState(0);
  const today = controller.todayDate();
  const groupLabel = (field: string, value: unknown) => {
    if (value === null || value === undefined || value === "") return "No value";
    if (field === "home_project") return lookups.projects.find((p) => p.id === value)?.name ?? String(value);
    if (FIELD_BY_KEY[field]?.type === "Person") return personName(lookups, value, String(value));
    return String(value);
  };
  const projectIds = scope.projectIds;
  // Completed initiatives are left out of the views by default (docs/28-DECISION-GATES.md section 9): the grid shows what is being worked on.
  // A filter on Initiative Phase or Initiative Status, or "Include completed", brings them back.
  const [includeCompleted, setIncludeCompleted] = useState(() => params.get("completed") === "1");
  const completedCount = useMemo(() => controller.rows.filter((r) => r.initiative_phase === "Completed").length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller, tick]);
  const asksForPhase = def.filters.some((f) => f.field === "initiative_phase" || f.field === "initiative_status");
  const hideCompleted = !includeCompleted && !asksForPhase;
  const visibleRows = useMemo(
    () =>
      controller.rows.filter(
        (r) =>
          added.has(r.id) ||
          ((projectIds === null || projectIds.includes(r.home_project)) && (!hideCompleted || r.initiative_phase !== "Completed") && matchesSearch(r, search, (id) => personName(lookups, id, "")) && matchesFilters(r, def.filters, { me: controller.mePerson(me), today })),
      ),
    // tick: the controller changes its rows in place, so a rebuild is requested by hand
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller, tick, projectIds, search, def.filters, added, me, hideCompleted],
  );

  // Tracker issues under each initiative ("Show issues", the third level): loaded once for the rows that are shown, when the option is on
  const [issueKids, setIssueKids] = useState<ReportChildren>({ jira: {}, github: {} });
  const [issuesFailed, setIssuesFailed] = useState(false);
  const issuesAsked = useRef(new Set<string>());
  const [issuesPending, setIssuesPending] = useState(0);
  const showIssues = def.showIssues === true;
  // the Group by panel counts the issue types, so it asks for the issues of the shown initiatives when it opens
  const [issuesWanted, setIssuesWanted] = useState(false);
  const issueFilter = useMemo<IssueFilter>(() => ({ types: def.issueTypes ?? null, hideDone: def.hideDoneIssues === true }), [def.issueTypes, def.hideDoneIssues]);
  const wantIssues = showIssues || issuesWanted;
  useEffect(() => {
    if (!wantIssues) { issuesAsked.current.clear(); return; }
    const ids = visibleRows.map((r) => r.id).filter((id) => !issuesAsked.current.has(id));
    if (ids.length === 0) return;
    for (const id of ids) issuesAsked.current.add(id);
    setIssuesPending((n) => n + 1);
    controller.childrenOf(ids)
      .then((c) => { setIssuesFailed(false); setIssueKids((p) => ({ jira: { ...p.jira, ...c.jira }, github: { ...p.github, ...c.github } })); })
      .catch(() => { for (const id of ids) issuesAsked.current.delete(id); setIssuesFailed(true); })
      .finally(() => setIssuesPending((n) => n - 1));
  }, [wantIssues, visibleRows, controller]);
  const issueTypes = useMemo(() => issueTypeCounts(visibleRows, issueKids), [visibleRows, issueKids]);
  const issuesLoading = issuesPending > 0;
  const displayRows = useMemo(() => {
    const grouped = buildGroupedRows(sortRows(visibleRows as unknown as Record<string, unknown>[], shownSort) as unknown as typeof visibleRows, def.groupBy, collapsed, groupLabel, def.thenBy ?? null);
    return showIssues ? withIssueRows(grouped, issueKids, collapsed, issueFilter) : grouped;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleRows, def.groupBy, def.thenBy, shownSort, collapsed, lookups, showIssues, issueKids, issueFilter]);
  // everything that can be folded, by level (the fold button steps through them, issue #663): the group headers of Group by, those of Then by inside them and,
  // with Show issues, the issues under each initiative that has some
  const foldLevels = useMemo(() => {
    const headers = def.groupBy
      ? buildGroupedRows(visibleRows, def.groupBy, new Set(), groupLabel, def.thenBy ?? null).filter((r): r is typeof r & GroupRow => "__group" in r)
      : [];
    const issueKeys = showIssues ? visibleRows.filter((r) => issueRowsOf(r, issueKids, issueFilter).length > 0).map((r) => issuesKey(r.id)) : [];
    return [
      { name: "groups", keys: headers.filter((g) => g.level === 0).map((g) => g.key) },
      { name: "sub-groups", keys: headers.filter((g) => g.level === 1).map((g) => g.key) },
      { name: "issues", keys: issueKeys },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleRows, def.groupBy, def.thenBy, lookups, showIssues, issueKids, issueFilter]);
  const foldKeys = useMemo(() => foldLevels.flatMap((l) => l.keys), [foldLevels]);
  const toggleGroup = useCallback((key: string) => setCollapsed((c) => { const n = new Set(c); if (!n.delete(key)) n.add(key); return n; }), []);
  // what a cell may ask the grid: fold a group, and (Show issues) the chip data of an initiative's name cell
  const issueInfo = useCallback((id: string) => { const r = controller.row(id); return r ? issueInfoOf(r, issueKids, collapsed, issueFilter) : null; }, [controller, issueKids, collapsed, issueFilter]);
  // The Actions column (issue #480): one click on a flag's button moves the phase now, or opens the gate request when the move passes a gate
  const [flagBusy, setFlagBusy] = useState<string | null>(null);
  const [gateFor, setGateFor] = useState<{ id: string; gate: GateId } | null>(null);
  // the 30, 60 and 90 day outcome reviews, for the flag that asks for them; without them the grid shows no such flag
  const [outcomeReviews, setOutcomeReviews] = useState<readonly OutcomeReview[] | undefined>(undefined);
  const loadOutcomeReviews = useCallback(() => { if (gates) gates.loadOutcomeReviews().then(setOutcomeReviews, () => setOutcomeReviews(undefined)); }, [gates]);
  useEffect(() => { loadOutcomeReviews(); }, [loadOutcomeReviews]);
  useEffect(() => { if (outcomeReviews) controller.setOutcomeReviews(outcomeReviews); }, [controller, outcomeReviews]);
  // numbers recorded in the panel change the Outcome reviews columns: read the reviews again when the panel moves to another initiative or closes
  useEffect(() => { loadOutcomeReviews(); }, [peekId, loadOutcomeReviews]);
  const runFlagAction = useCallback(async (itemId: string, flagKind: string) => {
    const row = controller.row(itemId);
    if (!gates || !row || !controller.canEdit) return;
    const flag = flagsOfRow(row, controller.todayDate(), { ...(outcomeReviews ? { outcomeReviews } : {}) }).find((f) => f.kind === flagKind);
    if (!flag?.action) return;
    const a = resolveFlagAction(flag.action, row.initiative_phase, openGateOf(row));
    if (a.kind === "requested" || a.kind === "decisions") return; // links to the Decisions page, not buttons
    if (a.kind === "open") { openPeek(itemId); return; }
    if (a.kind === "gate") { setGateFor({ id: itemId, gate: a.gate }); return; }
    setFlagBusy(`${itemId}:${flagKind}`);
    if (a.kind === "outcome-request") {
      const r = await gates.requestOutcomeReview(itemId, a.days);
      setFlagBusy(null);
      controller.notify(r.ok ? `${a.days} day metrics requested for ${row.item_code}. The Product Manager has been notified.` : `${row.item_code}: ${r.error}`);
      loadOutcomeReviews();
      return;
    }
    const r = await gates.move(itemId, a.to);
    setFlagBusy(null);
    if (r.ok) { controller.notify(`${row.item_code} moved to ${a.to}.`); void controller.refreshFromServer(); } else controller.notify(`${row.item_code} was not moved: ${r.error}`);
  }, [controller, gates, openPeek, outcomeReviews, loadOutcomeReviews]);
  const gridContext = useMemo<GridContext & Record<string, unknown>>(() => ({ toggleGroup, issueInfo, runFlagAction: (id: string, kind: string) => { void runFlagAction(id, kind); }, flagBusy, ...(outcomeReviews ? { outcomeReviews } : {}) }), [toggleGroup, issueInfo, runFlagAction, flagBusy, outcomeReviews]);
  useEffect(() => { apiRef.current?.refreshCells({ columns: ["actions", "flags"], force: true }); }, [flagBusy, outcomeReviews]);
  // the chips are drawn by the cells, which do not see a change of context by themselves
  useEffect(() => { if (showIssues) apiRef.current?.refreshCells({ columns: ["initiative_name"], force: true }); }, [showIssues, issueKids, collapsed, issueFilter]);
  const resetShown = () => setAdded(new Set());
  const setFilters = (filters: Filter[]) => { resetShown(); changeDef({ filters }); };
  const setSearchText = (t: string) => { resetShown(); setSearch(t); };

  const columnDefs = useMemo(
    () => buildColumns({ controller, lookups, today: () => controller.todayDate(), visible, order: def.columns, sorted: def.groupBy === null && shownSort.length === 0, pinned: pinnedSet, showIssues: def.showIssues === true, singleProject: projectIds?.length === 1, widths: def.widths }),
    [controller, lookups, visible, def.columns, def.groupBy, shownSort, pinnedSet, def.showIssues, projectIds, def.widths],
  );
  const exportFields = useMemo(() => def.columns.map((k) => FIELD_BY_KEY[k]!).filter(Boolean), [def.columns]);
  const showLater = def.columns.some((k) => (FIELD_BY_KEY[k]?.phase ?? 1) > 1 && k !== "project_rank");
  const filtered = visibleRows.length !== controller.rows.length;

  // A row whose rank changed jumps to its new place: keep the keyboard focus on it.
  useEffect(
    () =>
      controller.onFocusRequest((id) => {
        setTimeout(() => {
          const api = apiRef.current;
          const node = api?.getRowNode(id);
          if (api && node && node.rowIndex != null) {
            api.ensureNodeVisible(node, "middle");
            api.setFocusedCell(node.rowIndex, "stack_rank");
          }
        }, 0);
      }),
    [controller],
  );

  // Added and removed rows (quick-add, import and their undo): rebuild what is shown, and scroll to the last one added.
  const scrollToRef = useRef<string | null>(null);
  useEffect(
    () =>
      controller.onStructure((add, remove) => {
        setAdded((prev) => {
          const n = new Set(prev);
          for (const r of add) n.add(r.id);
          for (const r of remove) n.delete(r.id);
          return n;
        });
        setTick((t) => t + 1);
        const last = add[add.length - 1];
        if (last) scrollToRef.current = last.id;
      }),
    [controller],
  );
  useEffect(() => {
    const id = scrollToRef.current;
    const api = apiRef.current;
    if (!id || !api) return;
    const go = () => { const node = api.getRowNode(id); if (node) { api.ensureNodeVisible(node, "bottom"); scrollToRef.current = null; return true; } return false; };
    if (!go()) setTimeout(go, 60);
  }, [displayRows]);

  const groupedRef = useRef(false);
  useEffect(() => { groupedRef.current = def.groupBy !== null; }, [def.groupBy]);

  // Rows are changed in place by the controller; tell the grid which ones. Grouped rows are placed again.
  useEffect(
    () =>
      controller.subscribe((changed) => {
        const api = apiRef.current;
        if (!api) return;
        const here = changed.filter((r) => api.getRowNode(r.id));
        if (here.length > 0) api.applyTransaction({ update: here });
        // the warning mark of Planned Quarter depends on G2M Date (est), so its cell redraws even when its own value did not change
        if (here.length > 0 && api.getColumn("g2m_quarter")) api.refreshCells({ rowNodes: here.map((r) => api.getRowNode(r.id)!), columns: ["g2m_quarter"], force: true });
        if (here.length > 0 && groupedRef.current) setTick((t) => t + 1);
      }),
    [controller],
  );

  // GitHub changes items behind the grid's back (webhooks, Sync with GitHub): pick them up when the tab comes back and every minute while it is visible.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void controller.refreshFromServer(); };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh); };
  }, [controller]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (controller.status.pending > 0) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [controller]);

  const onCellKeyDown = (e: CellKeyDownEvent<GridItem>) => {
    const ke = e.event as KeyboardEvent | null;
    const colId = e.column.getColId();
    if (!ke || !e.data) return;
    if (e.api.getEditingCells().length > 0) return;
    if (ke.key === " " && !ke.ctrlKey && !ke.metaKey && !ke.altKey && !isExtraRow(e.data) && colId !== "ag-Grid-SelectionColumn") {
      ke.preventDefault(); // Space opens the item panel (the page would scroll otherwise)
      openPeek(e.data.id);
      return;
    }
    // Delete or Backspace with rows ticked, on the checkbox column or a read-only cell: ask to delete them (on an editable cell it clears the cell)
    if ((ke.key === "Delete" || ke.key === "Backspace") && controller.canEdit && (colId === "ag-Grid-SelectionColumn" || isReadOnlyColumn(colId)) && e.api.getSelectedRows().length > 0) {
      ke.preventDefault();
      setDeleteIds(e.api.getSelectedRows().map((r) => r.id));
      return;
    }
    if (isReadOnlyColumn(colId) && (ke.key === "Enter" || ke.key === "F2" || ke.key === "Delete" || ke.key === "Backspace" || ke.key.length === 1)) {
      if (ke.key.length === 1 && (ke.metaKey || ke.ctrlKey)) return; // copy etc.
      controller.notifyReadOnly(colId);
      return;
    }
    if (!controller.canEdit && (ke.key === "Enter" || ke.key === "F2" || ke.key === "Delete")) {
      controller.edit(e.data.id, "initiative_name", e.data.initiative_name); // shows the view-only message
      return;
    }
    if ((ke.key === "Delete" || ke.key === "Backspace") && isEditableColumn(colId)) {
      ke.preventDefault();
      const r = controller.clearCell(e.data.id, colId as EditableField);
      if (!r.ok) controller.notify(r.error);
    }
  };

  // The grid reads its handlers once: new function props on every render make it redo work on every edit.
  // They are stable wrappers that call the latest handlers.
  const latest = useRef({ onCellKeyDown, columns: [] as string[], visible: new Set<string>(), widths: undefined as Record<string, number> | undefined, changeDef: (() => {}) as (patch: Partial<ViewDef>) => void });
  useEffect(() => { latest.current = { onCellKeyDown, columns: def.columns, visible, widths: def.widths, changeDef }; });
  const onCellKeyDownStable = useCallback((e: CellKeyDownEvent<GridItem>) => latest.current.onCellKeyDown(e), []);
  const onSelectionChanged = useCallback((e: { api: GridApi<GridItem> }) => setSelected(e.api.getSelectedRows()), []);
  const onColumnMoved = useCallback((e: ColumnMovedEvent<GridItem>) => {
    if (!e.finished || e.source !== "uiColumnMoved") return;
    const { columns, visible: vis, changeDef: change } = latest.current;
    const ids = e.api.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => id in FIELD_BY_KEY && vis.has(id));
    if (ids.join() !== columns.filter((c) => ids.includes(c)).join()) change({ columns: ids });
  }, []);
  // A dragged width is part of the view (kept with it, saved with it); the column definitions are rebuilt from it, so it holds when the grid redraws.
  const onColumnResized = useCallback((e: ColumnResizedEvent<GridItem>) => {
    if (!e.finished || e.source !== "uiColumnResized" || !e.columns) return;
    const { visible: vis, widths, changeDef: change } = latest.current;
    const next = { ...(widths ?? {}) };
    for (const c of e.columns) { const id = c.getColId(); if (id in FIELD_BY_KEY && vis.has(id)) next[id] = Math.round(c.getActualWidth()); }
    change({ widths: next });
  }, []);
  const onGridReady = useCallback((e: { api: GridApi<GridItem> }) => { apiRef.current = e.api; }, []);
  const onCellFocused = useCallback((e: CellFocusedEvent<GridItem>) => {
    const row = e.rowIndex == null ? null : e.api.getDisplayedRowAtIndex(e.rowIndex)?.data;
    if (row && !isExtraRow(row)) setContextProject(row.home_project);
  }, []);
  const onCellDoubleClicked = useCallback((e: CellDoubleClickedEvent<GridItem>) => {
    const colId = e.column.getColId();
    if (isReadOnlyColumn(colId)) controller.notifyReadOnly(colId);
    else if (!controller.canEdit) controller.notify("You have view-only access. Ask an admin for the Creator role to edit.");
  }, [controller]);

  // clicking the code (R-12) of an initiative opens its panel; the name stays a cell you select and edit
  const onCellClicked = useCallback((e: CellClickedEvent<GridItem>) => {
    const colId = e.column.getColId();
    if ((e.event?.target as HTMLElement | null)?.closest?.("a.issue-link")) return; // the ticket link opens GitHub, not the panel
    if (colId === "item_code" && e.data && !isExtraRow(e.data) && e.api.getEditingCells().length === 0) openPeek(e.data.id);
  }, [openPeek]);

  /** Items in the order the grid shows them now (scope, search, filters and grouping applied; rows in collapsed groups and group headers left out). */
  const orderedIds = useMemo(() => displayRows.filter((r) => !isExtraRow(r)).map((r) => (r as GridItem).id), [displayRows]);
  const step = useCallback((delta: 1 | -1) => {
    const current = peekNow.current;
    if (orderedIds.length === 0 || !current) return;
    const i = orderedIds.indexOf(current);
    const next = orderedIds[i < 0 ? 0 : Math.min(orderedIds.length - 1, Math.max(0, i + delta))]!;
    if (next === current) return;
    peekNow.current = next;
    openPeek(next);
    const api = apiRef.current;
    const node = api?.getRowNode(next);
    if (api && node && node.rowIndex != null) { api.ensureNodeVisible(node, "middle"); api.setFocusedCell(node.rowIndex, "initiative_name"); }
  }, [orderedIds, openPeek]);
  const peekPosition = useMemo(() => {
    const i = peekId ? orderedIds.indexOf(peekId) : -1;
    return i < 0 ? undefined : { index: i, total: orderedIds.length };
  }, [peekId, orderedIds]);

  // J and K move to the next and previous initiative, Esc closes the panel; not while typing or in a menu or dialog
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!peekNow.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t !== document.body && !t.closest(".grid-card")) return;
      if (t.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu], .ag-cell-edit-wrapper, .ag-popup")) return;
      const go = e.key === "j" || e.key === "J" ? 1 : e.key === "k" || e.key === "K" ? -1 : 0;
      if (e.key === "Escape") { e.preventDefault(); openPeek(null); }
      else if (go !== 0) { e.preventDefault(); e.stopPropagation(); step(go); } // before the grid starts editing the cell with that letter
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [openPeek, step]);

  const onWrapperKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.key === "Escape" && !t.closest("input, textarea, select, [role=dialog], .set-menu, .popover-anchor") && selected.length > 0) { apiRef.current?.deselectAll(); return; }
    if (t.closest("input, textarea, [contenteditable=true]")) return; // let text fields keep their own undo
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); void controller.undo(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); void controller.redo(); }
  };

  // commands ask for the focus by state; an effect (not the render) touches the inputs
  const [focusReq, setFocusReq] = useState<{ target: "add" | "search"; n: number } | null>(null);
  useEffect(() => { if (focusReq) (focusReq.target === "add" ? quickAddRef : searchRef).current?.focus(); }, [focusReq]);
  const focusQuickAdd = useCallback(() => setFocusReq({ target: "add", n: Date.now() }), []);
  const focusSearch = useCallback(() => setFocusReq({ target: "search", n: Date.now() }), []);

  // Alt+N (Option+N) jumps to the quick-add row from anywhere on the page.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === "KeyN" && controller.canEdit) { e.preventDefault(); setFocusReq({ target: "add", n: Date.now() }); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [controller]);

  // ---- command palette (Ctrl+K / ⌘K)
  const [paletteOpen, setPaletteOpen] = useState(false);
  // the Shortcuts menu in the top bar can open the command palette
  useEffect(() => {
    const open = () => setPaletteOpen(true);
    window.addEventListener("pv:open-palette", open);
    return () => window.removeEventListener("pv:open-palette", open);
  }, []);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const locate = (id: string) => {
    const api = apiRef.current;
    const node = api?.getRowNode(id);
    if (!api || !node || node.rowIndex == null) {
      const row = controller.row(id);
      controller.notify(`${row?.item_code ?? "That item"} is hidden by the scope, search or filters. Clear them to see it.`);
      return;
    }
    api.ensureNodeVisible(node, "middle");
    api.setFocusedCell(node.rowIndex, "initiative_name");
  };
  const exportStamp = () => new Date().toISOString().slice(0, 10);
  /** The Export button: the selected rows when some are selected, else every row the filters show. */
  const rowsToExport = () => (selected.length > 0 ? selected : visibleRows);
  const exportName = (ext: string) => `roadmap${selected.length > 0 ? "-selection" : ""}-${exportStamp()}.${ext}`;
  /** After a file is handed to the browser, say which file and how many rows (a download otherwise gives no sign on the page). */
  const exportDone = (name: string, rows: number) => controller.notify(`Downloaded ${name} (${rows.toLocaleString("en-GB")} ${rows === 1 ? "row" : "rows"}). Check your Downloads folder.`);
  const exportCsv = () => {
    if (isDemo) return;
    const rows = rowsToExport();
    const name = exportName("csv");
    downloadCsv(name, selectionToCsv(rows, exportFields, lookups));
    exportDone(name, rows.length);
  };
  const exportXlsx = () => {
    if (isDemo) return;
    const rows = rowsToExport();
    const name = exportName("xlsx");
    selectionToXlsx(rows, exportFields, lookups, "Roadmap")
      .then((blob) => { downloadBlob(name, blob); exportDone(name, rows.length); })
      .catch(() => window.alert("The Excel file could not be made. Try the CSV file, or reload and try again."));
  };
  /** Roadmap with epics: each initiative with its linked tracker issues as collapsible rows beneath it. */
  const exportXlsxEpics = () => {
    if (isDemo) return;
    const rows = rowsToExport();
    controller.childrenOf(rows.map((r) => r.id))
      .then((children) => selectionToXlsxWithChildren(rows, exportFields, lookups, children, "Roadmap with epics"))
      .then((blob) => { const name = exportName("xlsx").replace("roadmap", "roadmap-with-epics"); downloadBlob(name, blob); exportDone(name, rows.length); })
      .catch(() => window.alert("The Excel file with epics could not be made. Try the plain Excel file, or reload and try again."));
  };
  const exportCount = selected.length > 0 ? selected.length : visibleRows.length;
  const syncIds = selected.length > 0 ? selected.map((r) => r.id) : visibleRows.map((r) => r.id);
  const openSync = () => { setPickedForSync(selected.map((r) => r.id)); setGithubIds(syncIds); };
  const shownCount = VISIBLE_FIELDS.filter((f) => visible.has(f.key) || (CORE_COLUMN_KEYS as readonly string[]).includes(f.key)).length;
  const commands = useMemo<Command[]>(() => {
    const out: Command[] = [];
    if (controller.canEdit && lookups.projects.length > 0) out.push({ id: "add", label: "Add initiative", group: "Actions", keywords: "new create quick add", hint: "Alt+N", run: focusQuickAdd });
    out.push({ id: "search", label: "Search initiatives", group: "Actions", keywords: "find filter", run: focusSearch });
    out.push(...viewsApi.commands);
    out.push({ id: "scope:all", label: "Show all projects", group: "Scope", keywords: "portfolio scope", run: () => scope.select({ kind: "all" }) });
    for (const sc of scopes) out.push({ id: `scope:${sc.id}`, label: `Go to scope: ${sc.name}`, group: "Scope", keywords: "portfolio", run: () => scope.select({ kind: "scope", id: sc.id }) });
    for (const p of projects) out.push({ id: `project:${p.id}`, label: `Show project: ${p.name}`, group: "Scope", run: () => scope.select({ kind: "project", id: p.id }) });
    out.push({ id: "sort:none", label: "Sort: global Stack Rank", group: "Sort", run: () => changeDef({ sort: [] }) });
    out.push({ id: "group:none", label: "Group by: no grouping", group: "Grouping", run: () => changeDef({ groupBy: null, thenBy: null }) });
    const pickable = groupPickerSections({ customerSafe: def.customerSafe === true }).flatMap((x) => x.fields);
    for (const f of pickable) if (f.key !== def.thenBy) out.push({ id: `group:${f.key}`, label: `Group by ${f.name}`, group: "Grouping", run: () => changeDef({ groupBy: f.key }) });
    if (showIssues) {
      const keys = visibleRows.filter((r) => issueRowsOf(r, issueKids, issueFilter).length > 0).map((r) => issuesKey(r.id));
      out.push({ id: "issues:collapse", label: "Collapse all issues", group: "Grouping", keywords: "fold hide epics stories tasks", run: () => setCollapsed((c) => new Set([...c, ...keys])) });
      out.push({ id: "issues:expand", label: "Expand all issues", group: "Grouping", keywords: "unfold show epics stories tasks", run: () => setCollapsed((c) => new Set([...c].filter((k) => !k.startsWith("issues:")))) });
    }
    if (def.customerSafe !== true) out.push({ id: "issues:toggle", label: showIssues ? "Hide issues under initiatives" : "Show issues under initiatives", group: "Grouping", keywords: "epics stories tasks tracker jira github children third level", run: () => changeDef({ showIssues: !showIssues }) });
    if (def.groupBy) {
      for (const f of pickable) if (f.key !== def.groupBy) out.push({ id: `then:${f.key}`, label: `Then by ${f.name}`, group: "Grouping", keywords: "second level group", run: () => changeDef({ thenBy: f.key }) });
      if (def.thenBy) out.push({ id: "then:none", label: "Then by: remove the second level", group: "Grouping", run: () => changeDef({ thenBy: null }) });
    }
    if (def.filters.length > 0) out.push({ id: "filters:clear", label: "Clear filters", group: "Filters", run: () => setFilters([]) });
    if (search) out.push({ id: "search:clear", label: "Clear search", group: "Filters", run: () => setSearchText("") });
    if (dirty) out.push({ id: "view:reset", label: "Reset view changes", group: "Views", run: resetChanges });
    if (controller.canEdit && lookups.projects.length > 0) out.push({ id: "import", label: "Import from spreadsheet", group: "Actions", keywords: "paste excel csv", run: () => setImportText("") });
    if (!isDemo) {
      out.push({ id: "export", label: "Export shown rows to file", group: "Actions", keywords: "csv download", run: exportCsv });
      out.push({ id: "export-xlsx", label: "Export shown rows to Excel file", group: "Actions", keywords: "xlsx excel download", run: exportXlsx });
      out.push({ id: "export-xlsx-epics", label: "Export Roadmap with epics (Excel file)", group: "Actions", keywords: "xlsx excel download epics children tracker jira github report", run: exportXlsxEpics });
    }
    if (controller.canEdit && selected.length > 0) out.push({ id: "delete", label: `Delete ${selected.length} selected ${selected.length === 1 ? "initiative" : "initiatives"}`, group: "Actions", keywords: "remove trash", hint: "Del", run: () => setDeleteIds(selected.map((r) => r.id)) });
    if (controller.canSeeTrash) out.push({ id: "go:trash", label: "Open Trash", group: "Go to", keywords: "deleted restore", run: () => router.push(uxHref("/trash")) });
    if (controller.canEdit) {
      out.push({ id: "undo", label: "Undo last change", group: "Actions", hint: mac ? "⌘Z" : "Ctrl+Z", run: () => void controller.undo() });
      out.push({ id: "redo", label: "Redo", group: "Actions", run: () => void controller.redo() });
    }
    if (gates && selected.length > 0) {
      const n = `${selected.length} selected ${selected.length === 1 ? "initiative" : "initiatives"}`;
      const run = (kind: GateActionKind) => () => window.dispatchEvent(new CustomEvent(GATE_ACTION_EVENT, { detail: kind }));
      if (controller.canEdit) out.push({ id: "gate:request", label: `Request gate for ${n}`, group: "Decision gates", keywords: "approval approve decision gate a b c", run: run("request") });
      out.push({ id: "gate:decide", label: `Decide the gate requests of ${n}`, group: "Decision gates", keywords: "approve go hold stop approval", run: run("decide") });
      if (controller.canEdit) out.push({ id: "gate:move", label: `Change phase of ${n}`, group: "Decision gates", keywords: "phase move next test experiment build", run: run("move") });
    }
    out.push({ id: "go:attention", label: "Go to Needs attention", group: "Go to", keywords: "attention suggestions stalled blocked build done hold conditions", run: () => router.push(uxHref("/attention")) });
    out.push({ id: "go:decisions", label: "Go to Decisions", group: "Go to", keywords: "gate approve approval request waiting decide", run: () => router.push(uxHref("/decisions")) });
    out.push({ id: "go:members", label: canAdminPeople ? "Open Members" : "Open People", group: "Go to", keywords: "members people roles", run: () => router.push(uxHref("/settings/members")) });
    out.push({ id: "go:security", label: "Open Sign-in & security", group: "Go to", keywords: "account password passkey two-factor", run: () => router.push(uxHref("/account?tab=security")) });
    return out;
    // the commands are rebuilt when what they act on changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, lookups, viewsApi.commands, scopes, projects, def, dirty, search, base, visibleRows, mac, focusQuickAdd, focusSearch, selected, gates, showIssues, issueKids, issueFilter]);
  const findItems = useMemo(
    () => (q: string) => controller.rows.filter((r) => matchesSearch(r, q)).slice(0, 6).map((r) => ({ id: r.id, label: `${r.item_code} ${r.initiative_name}`, run: () => locate(r.id) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller, displayRows],
  );

  // the latest time any initiative was in step with GitHub (the Last Synced column), as "4 minutes ago"; recomputed every 30 seconds
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNowTick(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const lastGithubSync = useMemo(() => latestTime(controller.rows.map((r) => r.last_synced)), [controller.rows]);
  const contextForQuickAdd = contextProject ?? (projectIds && projectIds.length === 1 ? projectIds[0]! : null);
  return (
    <>
    <div ref={headRef}>
    <PageHeader chips={<>{def.filters.map((f, i) => (
        <span key={i} className="token-chip">
          {summarize(f, lookups)}{" "}
          <button type="button" className="chip-x" aria-label={`Remove filter ${summarize(f, lookups)}`} onClick={() => setFilters(def.filters.filter((_, j) => j !== i))}>×</button>
        </span>
      ))}</>} title={headLeft} views={<ViewBar api={viewsApi} />} tools={headRight} count={`${(filtered ? visibleRows.length : controller.rows.length).toLocaleString("en-GB")} initiatives`} scope={scope.selection.kind !== "all" ? scope.label : null}>
      
      {baseMissing && <div className="view-dirty" role="status">This view is private to its owner or no longer exists. Showing Prioritisation.</div>}
    </PageHeader>
    </div>
    <section
      ref={cardRef}
      className="grid-card"
      aria-label="Roadmap"
      onKeyDownCapture={onWrapperKeyDown}
      onPaste={(e) => {
        // cells copied from a spreadsheet, pasted anywhere on the grid (not into a text box): open the import
        if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable=true]") || !controller.canEdit) return;
        const pasted = e.clipboardData.getData("text");
        if (/[\t\n]/.test(pasted.trim())) { e.preventDefault(); setImportText(pasted); }
      }}
    >
      <div className="pvbar" role="region" aria-label="Roadmap tools">
        <div className="pvbar-s1">
          <FilterPanel filters={def.filters} onChange={setFilters} lookups={lookups} quarters={controller.rows.map((r) => r.g2m_quarter)} openValues={(k) => controller.openValues(k)} today={today} matching={visibleRows.length} total={controller.rows.length} />
          <ColumnsPanel def={def} defaultDef={bDef} customerSafe={def.customerSafe === true} onApply={changeColumns} shown={shownCount} />
          <GroupMenu
            state={{ groupBy: def.groupBy, thenBy: def.thenBy ?? null, showIssues, issueTypes: def.issueTypes ?? null, hideDone: def.hideDoneIssues === true }}
            customerSafe={def.customerSafe === true} issueTypes={issueTypes} issuesLoading={issuesLoading} onOpenIssues={() => setIssuesWanted(true)}
            onChange={(g) => changeDef({ groupBy: g.groupBy, thenBy: g.thenBy, showIssues: g.showIssues, issueTypes: g.issueTypes ?? undefined, hideDoneIssues: g.hideDone })}
          />
          <FoldAllButton keys={foldKeys} levels={foldLevels} collapsed={collapsed} onChange={setCollapsed} what="groups and issues" />
          {ux === "v2" && !compactToolbar && completedCount > 0 && !asksForPhase && (() => {
            const toggle = () => { const next = !includeCompleted; setIncludeCompleted(next); setQueryParam("completed", next ? "1" : null); };
            const label = includeCompleted ? "Hide completed" : `Include completed (${completedCount})`;
            return (
              <button type="button" className={includeCompleted ? "tool-btn tool-btn-on" : "tool-btn"} aria-pressed={includeCompleted} title="Completed initiatives are hidden by default so the grid shows what is being worked on" onClick={toggle}>{label}</button>
            );
          })()}
          {ux === "v2" && <span className="pvbar-spacer" aria-hidden="true" />}
          <label className="pvbar-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#5b6272" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input
              ref={searchRef}
              type="search"
              aria-label="Search initiatives"
              placeholder="Search initiatives"
              value={search}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setSearchText(""); }}
            />
          </label>
          {(() => {
            // what does not fit moves into "More" (issue #403): Paste table first, then Include completed, then Export, then Sync
            const items: OverflowItem[] = [];
            const putCompletedInOverflow = ux !== "v2" || compactToolbar;
            if (putCompletedInOverflow && completedCount > 0 && !asksForPhase && ux !== "v2") {
              const toggle = () => { const next = !includeCompleted; setIncludeCompleted(next); setQueryParam("completed", next ? "1" : null); };
              const label = includeCompleted ? "Hide completed" : `Include completed (${completedCount})`;
              items.push({
                id: "completed", rank: 3,
                node: (
                  <button type="button" className={includeCompleted ? "tool-btn tool-btn-on" : "tool-btn"} aria-pressed={includeCompleted} title="Completed initiatives are hidden by default so the grid shows what is being worked on" onClick={toggle}>{label}</button>
                ),
                entry: { label, active: includeCompleted, onSelect: toggle },
              });
            }
            if (!isDemo) items.push({
              id: "export", rank: 2,
              node: (
                <Popover tool="export" label={<><DownloadIcon />{selected.length > 0 ? `Export ${selected.length} selected` : "Export"}</>} active={selected.length > 0}>
                  {(close) => (
                    <div role="menu" aria-label="Export" className="export-menu">
                      <p className="export-head">
                        Exporting {exportCount.toLocaleString("en-GB")} {exportCount === 1 ? "row" : "rows"}
                        <span>{selected.length > 0 ? "the selected ones" : filtered ? "with your filters" : "all shown"} · the columns you see</span>
                      </p>
                      <button type="button" role="menuitem" className="export-item" onClick={() => { close(); exportXlsx(); }}>
                        <strong>Excel file (.xlsx)</strong>
                        <span>Keeps dates, numbers and ticket links</span>
                      </button>
                      <button type="button" role="menuitem" className="export-item" onClick={() => { close(); exportCsv(); }}>
                        <strong>CSV file (.csv)</strong>
                        <span>Plain text, for other tools</span>
                      </button>
                      <button type="button" role="menuitem" className="export-item" onClick={() => { close(); exportXlsxEpics(); }}>
                        <strong>Roadmap with epics (.xlsx)</strong>
                        <span>Each initiative with its linked Jira or GitHub issues beneath it</span>
                      </button>
                    </div>
                  )}
                </Popover>
              ),
              entry: { label: `Export CSV (${exportCount.toLocaleString("en-GB")} ${exportCount === 1 ? "row" : "rows"})`, onSelect: exportCsv, title: "The columns you see" },
              more: [
                { label: `Export Excel (${exportCount.toLocaleString("en-GB")} ${exportCount === 1 ? "row" : "rows"})`, onSelect: exportXlsx, title: "The columns you see, with dates, numbers and ticket links kept" },
                { label: "Export Roadmap with epics (Excel)", onSelect: exportXlsxEpics, title: "Each initiative with its linked Jira or GitHub issues beneath it, collapsible" },
              ],
            });
            if (controller.canEdit && lookups.projects.length > 0) {
              items.push({
                id: "paste", rank: 4,
                node: <button type="button" className="tool-btn" onClick={() => setImportText("")}>Paste table</button>,
                entry: { label: "Paste table", onSelect: () => setImportText("") },
              });
            }
            if (controller.canEdit) {
              const platforms = syncPlatforms(lookups, (selected.length > 0 ? selected : visibleRows).map((r) => r.home_project));
              const can = platforms.length > 0;
              const label = syncLabel(platforms, selected.length);
              items.push({
                id: "sync", rank: 1,
                node: can ? (
                  <button type="button" className="tool-btn" onClick={openSync} title={syncTitle(platforms)}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 12a8 8 0 0 1-14 5M4 12a8 8 0 0 1 14-5" /><path d="M18 3v4h-4M6 21v-4h4" /></svg>
                    {label}
                  </button>
                ) : (
                  <button type="button" className="tool-btn" disabled title={syncTitle([])}>{syncLabel([])}</button>
                ),
                entry: { label: can ? label : syncLabel([]), disabled: !can, title: syncTitle(can ? platforms : []), onSelect: openSync },
              });
            }
            if (ux === "v2" && compactToolbar && completedCount > 0 && !asksForPhase) {
              const toggle = () => { const next = !includeCompleted; setIncludeCompleted(next); setQueryParam("completed", next ? "1" : null); };
              const label = includeCompleted ? "Hide completed" : `Include completed (${completedCount})`;
              items.push({
                id: "completed", rank: 5,
                node: (
                  <button type="button" className={includeCompleted ? "tool-btn tool-btn-on" : "tool-btn"} aria-pressed={includeCompleted} title="Completed initiatives are hidden by default so the grid shows what is being worked on" onClick={toggle}>{label}</button>
                ),
                entry: { label, active: includeCompleted, onSelect: toggle },
              });
            }
            return <OverflowBar items={items} label="More tools" moreLabel="More tools" />;
          })()}
          {ux === "v2" && <span className="pvbar-sep" aria-hidden="true" />}
          <StatusInline controller={controller} />
        </div>
        <StatusAlerts controller={controller} />
        {selected.length > 0 && <BulkBar controller={controller} lookups={lookups} selected={selected} onClear={() => apiRef.current?.deselectAll()} onSelectAll={() => apiRef.current?.selectAll()} onDelete={() => setDeleteIds(selected.map((r) => r.id))} total={visibleRows.length} me={me} {...(gates ? { gates } : {})} />}
        {controller.canEdit && lookups.projects.length > 0 && <QuickAddBar controller={controller} lookups={lookups} contextProject={contextForQuickAdd} inputRef={quickAddRef} />}
      </div>
      {gates && gateFor && controller.row(gateFor.id) && <RequestGateDialog source={gates} me={me} initialGate={gateFor.gate} items={[controller.row(gateFor.id) as never]} onClose={() => setGateFor(null)} onDone={() => { setGateFor(null); void controller.refreshFromServer(); }} />}
      {githubIds && <GithubPushDialog ids={githubIds} pickedIds={pickedForSync} newItems={newItems} onClose={() => setGithubIds(null)} onTakenOver={(c) => controller.recordTakenOver(c)} onDone={() => { void controller.refreshFromServer({ reloadPanels: true }); }} />}
      {deleteIds && <DeleteDialog controller={controller} ids={deleteIds} onClose={closeDelete} onDeleted={() => apiRef.current?.deselectAll()} />}
      {importText !== null && (
        <ImportDialog controller={controller} lookups={lookups} defaultProject={contextForQuickAdd} initialText={importText} onClose={() => setImportText(null)} />
      )}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} findItems={findItems} />
      <div className={peekId ? "grid-split grid-split-open" : "grid-split"}>
      <div ref={wrapRef} className="grid-wrap" data-testid="grid" data-issues={showIssues ? "on" : undefined} style={gridHeight ? { height: gridHeight } : undefined}>
        <AgGridReact<GridItem>
          theme={GRID_THEME}
          rowData={displayRows as unknown as GridItem[]}
          columnDefs={columnDefs}
          getRowId={getRowId}
          getRowClass={rowEdge}
          context={gridContext}
          isFullWidthRow={isFullWidthRow}
          fullWidthCellRenderer={FullWidthRenderer as never}
          defaultColDef={DEFAULT_COL_DEF}
          rowSelection={ROW_SELECTION}
          selectionColumnDef={SELECTION_COLUMN}
          onSelectionChanged={onSelectionChanged}
          onColumnMoved={onColumnMoved}
          onColumnResized={onColumnResized}
          enterNavigatesVerticallyAfterEdit
          suppressColumnVirtualisation={renderAllColumns}
          stopEditingWhenCellsLoseFocus
          onGridReady={onGridReady}
          onCellFocused={onCellFocused}
          onCellKeyDown={onCellKeyDownStable}
          tooltipShowDelay={500}
          headerHeight={showLater ? 46 : ux === "v2" ? 32 : 28}
          {...(ux === "v2" ? { getRowHeight: (p: { data?: unknown }) => (isIssueRow(p.data) ? 26 : isGroup(p.data) ? (((p.data as GroupRow).level ?? 0) > 0 ? 28 : 32) : 37) } : {})}
          onCellDoubleClicked={onCellDoubleClicked}
          onCellClicked={onCellClicked}
        />
      </div>
      {peekId && (
        <ItemPanel
          controller={controller} lookups={lookups} itemId={peekId} me={me} mode="peek" position={peekPosition}
          onClose={() => openPeek(null)} onPrev={() => step(-1)} onNext={() => step(1)} height={gridHeight ?? undefined} {...(gates ? { gates } : {})}
        />
      )}
      </div>
      <p ref={footRef} className="grid-foot">
        {filtered ? `${visibleRows.length.toLocaleString("en-GB")} of ${controller.rows.length.toLocaleString("en-GB")} items shown` : `${controller.rows.length.toLocaleString("en-GB")} items`} · {def.groupBy ? `Grouped by ${groupSummary(def.groupBy, def.thenBy).replace(" › ", ", then ")}, ${shownSort.length > 0 ? `sorted by ${shownSort.map((x) => FIELD_BY_KEY[x.field]?.name).join(", then ")} inside each group` : "rank order inside each group"}` : sortSummary(shownSort)} · Keyboard shortcuts are under Shortcuts, top right · A lock in a column header means the values come from {trackerWords(lookups)}
        {status.pending > 0 ? "" : ""}
        {showIssues && issuesFailed && <> · Issues could not be loaded; turn Show issues off and on to retry</>}
        {lastGithubSync && <> · <span title="The latest time any initiative was in step with GitHub">Last synced with GitHub {agoLabel(lastGithubSync, nowTick)}</span></>}
      </p>
    </section>
    </>
  );
}

/** A tray with a down arrow: the sign that a button hands you a file. */
function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 1.5v7M4 6l3 3 3-3M2 10v1.5A1 1 0 0 0 3 12.5h8a1 1 0 0 0 1-1V10" />
    </svg>
  );
}
