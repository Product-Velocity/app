"use client";

import { useMemo, type ReactNode } from "react";
import {
  BAR_DIMS, DIM_LABEL, REPORT_FILTER_DIMS, REPORT_QUICK_FILTERS, emptyReport, localToday, quarterFromToday, reportFilterCount, reportQuickOn, toggleDrill, toggleReportQuick,
  type ReportDim, type ReportQuickGroup, type ReportState,
} from "@pv/domain";
import { Popover } from "../portfolio/popover";
import type { PortfolioController } from "../portfolio/controller";
import { StatusAlerts, StatusInline } from "../portfolio/status-strip";
import type { ReportEnv } from "./report-env";

const ICON: Record<string, string> = {
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4", person: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0", star: "M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.4l6-.8z",
  attention: "M12 3 2 20h20zM12 10v5M12 18v.5", clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2", layers: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
};
const ICON_OF: Record<string, string> = {
  "this-quarter": "calendar", "next-quarter": "calendar", unscheduled: "calendar", mine: "person", "no-pm": "person", "phase-plan": "layers", "phase-build": "layers", "phase-launch": "layers",
  active: "clock", "on-hold": "clock", attention: "attention", "on-track": "clock", "high-impact": "star",
};
const GROUPS: ReportQuickGroup[] = ["When", "Who", "Stage", "Status and health", "Priority"];

/** Tags with a ×, and a list to add another value: one filter of the panel. */
function DimRow({ dim, env }: { dim: ReportDim; env: ReportEnv }) {
  const { state, label, choices, setFilter } = env;
  const picked = state.filters[dim] ?? [];
  const left = choices(dim).filter((v) => !picked.includes(v));
  const years = dim === "quarter" ? [...new Set(choices(dim).filter((c) => /^Q\d \d{4}$/.test(c)).map((c) => c.slice(3)))] : [];
  return (
    <div className={dim === "quarter" ? "rp-dim rp-dim-wide" : "rp-dim"} role="group" aria-label={DIM_LABEL[dim]}>
      <span className="rp-dim-name">{DIM_LABEL[dim]}</span>
      <span className="multi">
        {picked.map((v) => (
          <span key={v} className="multi-tag">
            {label(dim, v)}
            <button type="button" aria-label={`Remove ${label(dim, v)} from ${DIM_LABEL[dim]}`} onClick={() => setFilter(dim, picked.filter((x) => x !== v))}>
              <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m2 2 6 6M8 2 2 8" /></svg>
            </button>
          </span>
        ))}
        {left.length > 0 && (
          <select aria-label={`Add ${DIM_LABEL[dim]}`} value="" onChange={(e) => { if (e.target.value) setFilter(dim, [...picked, e.target.value]); }}>
            <option value="">{picked.length === 0 ? "Any" : "Add…"}</option>
            {left.map((v) => <option key={v} value={v}>{label(dim, v)}</option>)}
          </select>
        )}
      </span>
      {years.map((year) => (
        <button key={year} type="button" className="link-button" onClick={() => setFilter(dim, [...new Set([...picked, ...[1, 2, 3, 4].map((q) => `Q${q} ${year}`)])])}>Full year {year}</button>
      ))}
    </div>
  );
}

/**
 * Every filter of the Reports tab in one panel, the same Filter button and panel as the Grid, Gantt and Cards: one-click quick filters on top
 * (more of them than elsewhere, grouped), then a picker for each dimension and the two switches. Applied as you go; it all lives in the one
 * report state, so the address, the printed header and a shared link carry it.
 */
export function ReportFilterPanel({ env, setState, me, name = "Filter" }: { env: ReportEnv; setState: (f: (s: ReportState) => ReportState) => void; me: string | null; /** The button's name: "Filter", or a longer one where the page has a second filter (the Changes report). */ name?: string }) {
  const { state, rows, inScope } = env;
  const ctx = useMemo(() => ({ me, today: localToday() }), [me]);
  const n = reportFilterCount(state, REPORT_FILTER_DIMS);
  const reset = () => setState((s) => ({ ...emptyReport(), archived: s.archived, aiDrafts: s.aiDrafts }));
  return (
    <Popover wide staged tool="filter" label={<>{name}: <strong className="count-badge">{n === 0 ? "None" : `${n} active`}</strong></>} active={n > 0}>
      {(close) => (
        <div role="group" aria-label="Filters">
          <div className="panel-section">
            <div className="panel-head"><h2>Quick filters</h2><span className="panel-note">One click. Click again to remove. Filters on different fields combine with AND; two on one field match either.</span></div>
            {GROUPS.map((g) => {
              const list = REPORT_QUICK_FILTERS.filter((q) => q.group === g);
              return (
                <div key={g} className="qf-group" role="group" aria-label={g}>
                  <span className="qf-group-name">{g}</span>
                  <div className="qf-row">
                    {list.map((q) => {
                      const on = reportQuickOn(state, q, ctx);
                      const unavailable = q.values(ctx).length === 0;
                      return (
                        <button key={q.id} type="button" className="qf" aria-pressed={on} disabled={unavailable} title={unavailable ? "Not available: you are not a member of this workspace" : q.hint} onClick={() => setState((s) => toggleReportQuick(s, q, ctx))}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={ICON[ICON_OF[q.id] ?? "calendar"]} /></svg>
                          {q.label}
                          {(q.id === "this-quarter" || q.id === "next-quarter") && <span className="muted qf-sub">{quarterFromToday(ctx.today, q.id === "this-quarter" ? 0 : 1)}</span>}
                          {on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <hr className="panel-rule" />
          <div className="panel-section">
            <div className="panel-head"><h2>Filters</h2><span className="panel-note">Several values on one field match any of them; different fields must all match (AND).</span></div>
            <div className="rp-dims">{BAR_DIMS.map((dim) => <DimRow key={dim} dim={dim} env={env} />)}</div>
            <div className="rp-includes">
              <label className="rp-toggle"><input type="checkbox" checked={state.archived} onChange={(e) => setState((s) => ({ ...s, archived: e.target.checked }))} />Include archived</label>
              <label className="rp-toggle"><input type="checkbox" checked={state.aiDrafts} onChange={(e) => setState((s) => ({ ...s, aiDrafts: e.target.checked }))} />Include AI drafts</label>
            </div>
          </div>
          <div className="panel-foot">
            <span><strong>{rows.length.toLocaleString("en-GB")}</strong> of {inScope.length.toLocaleString("en-GB")} initiatives match</span>
            <span className="panel-note">Applied as you go</span>
            <span className="grow" />
            {n > 0 && <button type="button" className="btn btn-link" onClick={reset}>Clear all</button>}
            <button type="button" className="btn btn-primary" onClick={close}>Done</button>
          </div>
        </div>
      )}
    </Popover>
  );
}

/** Words for one chip: "Planned Quarter: Q4 2026, Q1 2027". */
const chipText = (env: ReportEnv, dim: ReportDim) => `${DIM_LABEL[dim]}: ${(env.state.filters[dim] ?? []).map((v) => env.label(dim, v)).join(", ")}`;

/** The chips of the active filters for the page header (each removes its filter), like the other screens. */
export function ReportFilterChips({ env }: { env: ReportEnv }) {
  return (
    <>
      {REPORT_FILTER_DIMS.filter((d) => (env.state.filters[d]?.length ?? 0) > 0).map((d) => (
        <span key={d} className="token-chip">
          {chipText(env, d)}{" "}
          <button type="button" className="chip-x" aria-label={`Remove filter ${chipText(env, d)}`} onClick={() => env.setFilter(d, [])}>×</button>
        </span>
      ))}
    </>
  );
}

/**
 * The toolbar under the header (same bar as Grid, Gantt and Cards): the Filter button on the left, the report's tools on the right, then in v2 the
 * autosave status with Undo, Redo and Refresh (v1 keeps its status strip above), then the pills from clicking a chart.
 */
export function ReportFilters({ env, setState, me, extra, controller, inlineStatus, name }: { env: ReportEnv; setState: (f: (s: ReportState) => ReportState) => void; me: string | null; extra?: ReactNode; controller: PortfolioController; inlineStatus: boolean; name?: string }) {
  const { state, label } = env;
  return (
    <>
      <div className="pvbar rp-toolbar" role="region" aria-label="Report tools">
        <div className="pvbar-s1">
          <ReportFilterPanel env={env} setState={setState} me={me} {...(name ? { name } : {})} />
          <span className="pvbar-spacer" aria-hidden="true" />
          {extra}
          {inlineStatus && (
            <>
              <span className="pvbar-sep" aria-hidden="true" />
              <StatusInline controller={controller} />
            </>
          )}
        </div>
        {inlineStatus && <StatusAlerts controller={controller} />}
      </div>

      {state.drill.length > 0 && (
        <ul className="rp-pills" aria-label="Filters from clicking the charts">
          {state.drill.map((d) => (
            <li key={`${d.dim}:${d.value}`}>
              <button type="button" className="rp-pill" onClick={() => setState((s) => toggleDrill(s, d.dim, d.value))} aria-label={`Remove filter ${DIM_LABEL[d.dim]}: ${label(d.dim, d.value)}`}>
                {DIM_LABEL[d.dim]}: {label(d.dim, d.value)} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
