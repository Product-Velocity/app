"use client";

import { useMemo, useState } from "react";
import { FIELD_BY_KEY, QUICK_EDIT_MAX, filledCount, groupOrder, isEmptyValue, isRowValued, panelSections, pinnableFields, quickEditKeys, type FieldDef } from "@pv/domain";
import { FieldRow, type FieldCtx } from "./item-fields";
import { formatField } from "./format";
import { peopleOf } from "./people";
import { PanelBlock, PanelSection, useLocalPref } from "./panel-section";

/** Moved to the Spec tab: they are added and edited there (issue #325). */
const MOVED_TO_SPEC = ["screenshots", "artifacts", "documents", "ready_for_build", "ready_for_build_by", "agent_ready"];
/** Shown on the Jira or GitHub tab, so not repeated here. */
/** Edited in the top bar of the panel. */
const MOVED_TO_HEADER = ["initiative_name", "initiative_group"];
const MOVED_TO_TRACKER = ["issues_closed", "issues_total", "planned_scope", "tracker_ownership"];
/** The few text fields that explain the initiative: shown under Quick edit so they read first. */
const BRIEF_KEYS = ["hypothesis", "kr_metric", "dependencies_blockers"];

/** Whether a field answers a search: every word is found in its name, key or help text. */
const fieldMatches = (f: { name: string; key: string; description?: string | null }, q: string) => {
  const hay = `${f.name} ${f.key} ${f.description ?? ""}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};

/**
 * The Overview tab (issue #794): Quick edit (the fields people change most, by phase, or the person's own), the case in brief, then every field in
 * sections ordered for the phase. Sections start open and close on a click; fields with no value are hidden until asked for.
 */
export function Overview({ ctx, itemId }: { ctx: FieldCtx; itemId: string }) {
  const row = ctx.controller.row(itemId)!;
  const values = row as unknown as Record<string, unknown>;
  const phase = typeof row.initiative_phase === "string" ? row.initiative_phase : null;
  const sections = useMemo(() => panelSections(), []);
  const [query, setQuery] = useState("");
  const [hideEmpty, setHideEmpty] = useLocalPref<boolean>("pv.panel.hideEmpty", true);
  const [pins, setPins] = useLocalPref<string[] | null>("pv.panel.pins", null);
  const [pinning, setPinning] = useState(false);
  const [emptyShown, setEmptyShown] = useState<ReadonlySet<string>>(new Set());
  const q = query.trim();
  const quickKeys = quickEditKeys(phase, pins);
  const today = ctx.controller.todayDate();
  const fmt = (f: FieldDef) => formatField(f, values[f.key], { today, people: peopleOf(ctx.lookups), projects: ctx.lookups.projects });

  const byGroup = new Map(sections.map((s) => [s.group, s]));
  const ordered = groupOrder(phase, sections.map((s) => s.group)).map((g) => byGroup.get(g)!);

  const placed = new Set([...quickKeys, ...BRIEF_KEYS]);
  const shown = ordered
    .map((s) => {
      const base = s.fields.filter((f) => f.key !== "health" && !MOVED_TO_SPEC.includes(f.key) && !MOVED_TO_TRACKER.includes(f.key) && !MOVED_TO_HEADER.includes(f.key));
      // a field pinned in Quick edit or shown in the brief has its editor there, once; a search shows every match where it belongs
      const matching = q ? base.filter((f) => fieldMatches(f, q)) : base.filter((f) => !placed.has(f.key));
      const hideHere = !q && hideEmpty && !emptyShown.has(s.group);
      const visible = hideHere ? matching.filter((f) => !(isRowValued(f) && isEmptyValue(values[f.key]))) : matching;
      return { ...s, base, visible, hidden: matching.length - visible.length, counts: filledCount(base, values) };
    })
    .filter((s) => s.base.length > 0 && (!q || s.visible.length > 0));
  const healthShown = !q || fieldMatches(FIELD_BY_KEY.health!, q);
  const found = shown.reduce((n, s) => n + s.visible.length, 0) + (q && healthShown ? 1 : 0);

  /** One line that says what is in a section: its first two values, or why it is empty. */
  const summaryOf = (s: (typeof shown)[number]): string => {
    if (s.allLater) return `Arrives in phase ${Math.min(...s.fields.map((f) => f.phase))}`;
    const filled = s.base.filter((f) => isRowValued(f) && !isEmptyValue(values[f.key])).slice(0, 2).map((f) => `${f.name}: ${fmt(f) || String(values[f.key])}`);
    return filled.length > 0 ? filled.join(" · ") : "Nothing filled yet";
  };

  return (
    <div className="ip-overview">
      <div className="ip-search" role="search">
        <input
          type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search fields" aria-label="Search the fields of this initiative"
          onKeyDown={(e) => { if (e.key === "Escape" && query) { setQuery(""); e.stopPropagation(); } }}
        />
        {q && <span className="muted ip-search-count" role="status">{found === 0 ? "No field matches." : `${found} ${found === 1 ? "field" : "fields"}`}</span>}
      </div>

      {!q && (
        <PanelBlock n={1} tone="tint" title="Quick edit" note={pins ? "Your pins" : `Pinned for ${phase ?? "Build"}`} className="ip-quick">
          <div className="ip-quick-grid">
            {quickKeys.map((k) => <FieldRow key={k} f={FIELD_BY_KEY[k]!} row={row} ctx={ctx} />)}
          </div>
          <p className="ip-pin-actions">
            <button type="button" className="link-button" aria-expanded={pinning} onClick={() => setPinning((v) => !v)}>{pinning ? "Done" : "Customize pins"}</button>
          </p>
          {pinning && (
            <PinPicker
              selected={quickKeys} custom={pins !== null}
              onChange={(keys) => setPins(keys)} onReset={() => setPins(null)}
            />
          )}
        </PanelBlock>
      )}
      {q && healthShown && <div className="ip-health"><FieldRow f={FIELD_BY_KEY.health!} row={row} ctx={ctx} /></div>}

      {!q && (
        <PanelBlock n={2} title="The case in brief" note="Read first, edit in place">
          <div className="ip-fields">{BRIEF_KEYS.filter((k) => FIELD_BY_KEY[k]).map((k) => <FieldRow key={k} f={FIELD_BY_KEY[k]!} row={row} ctx={ctx} />)}</div>
        </PanelBlock>
      )}

      <div className="ip-block-head ip-all-head">
        {!q && <span className="ip-badge" aria-hidden="true">3</span>}
        <h3>{q ? "Matching fields" : "All details"}</h3>
        {!q && <span className="muted ip-block-note">All fields, in sections ordered for {phase ?? "this phase"}. Click a title to close it.</span>}
        {!q && (
          <label className="ip-hide-empty">
            <input type="checkbox" checked={hideEmpty} onChange={(e) => { setHideEmpty(e.target.checked); setEmptyShown(new Set()); }} /> Hide empty fields
          </label>
        )}
      </div>

      {shown.map((s) => (
        <PanelSection
          key={`${s.group}-${q ? "q" : "all"}`} title={s.group}
          summary={q ? `${s.visible.length} matching` : summaryOf(s)}
          {...(q || s.allLater ? {} : { filled: s.counts.filled, of: s.counts.of })}
        >
          {s.visible.length > 0 && <div className="ip-fields">{s.visible.map((f) => <FieldRow key={f.key} f={f} row={row} ctx={ctx} />)}</div>}
          {s.visible.length === 0 && s.hidden > 0 && <p className="muted ip-sec-empty">{s.hidden === 1 ? "The one field here is empty." : `All ${s.hidden} fields here are empty.`}</p>}
          {s.hidden > 0 && (
            <p className="ip-sec-empty">
              <button type="button" className="link-button" onClick={() => setEmptyShown(new Set([...emptyShown, s.group]))}>Show {s.hidden} empty {s.hidden === 1 ? "field" : "fields"}</button>
            </p>
          )}
        </PanelSection>
      ))}

      {!q && <ReviewBar ctx={ctx} itemId={itemId} />}
    </div>
  );
}

/** Pick up to eight fields to pin. Health is always pinned. The pins stay in this browser. */
function PinPicker({ selected, custom, onChange, onReset }: { selected: string[]; custom: boolean; onChange: (keys: string[]) => void; onReset: () => void }) {
  const all = useMemo(() => pinnableFields().filter((f) => f.key !== "health"), []);
  const full = selected.length >= QUICK_EDIT_MAX;
  return (
    <div className="ip-pins" role="group" aria-label="Choose the pinned fields">
      <p className="muted">Pick up to {QUICK_EDIT_MAX} fields. They show in Quick edit on every initiative, on this device. {selected.length} of {QUICK_EDIT_MAX} chosen.</p>
      <div className="ip-pins-list">
        <label><input type="checkbox" checked disabled /> Health <span className="muted">(always)</span></label>
        {all.map((f) => {
          const on = selected.includes(f.key);
          return (
            <label key={f.key}>
              <input type="checkbox" checked={on} disabled={!on && full} onChange={() => onChange(on ? selected.filter((k) => k !== f.key) : [...selected, f.key])} /> {f.name}
            </label>
          );
        })}
      </div>
      {custom && <p><button type="button" className="btn" onClick={onReset}>Use the phase default again</button></p>}
    </div>
  );
}

/** Health is set by people: when it was last reviewed, and the suggestion banner (suggestions arrive with the tracker sync). */
function ReviewBar({ ctx, itemId }: { ctx: FieldCtx; itemId: string }) {
  const row = ctx.controller.row(itemId)!;
  const reviewed = row.last_reviewed_at ? formatField(FIELD_BY_KEY.last_reviewed_at!, row.last_reviewed_at, { today: ctx.controller.todayDate(), people: peopleOf(ctx.lookups), projects: ctx.lookups.projects }) : null;
  const today = ctx.controller.todayDate().toISOString().slice(0, 10);
  return (
    <section className="ip-foot" aria-label="Review">
      <SuggestionBanner suggestion={null} />
      <div className="ip-review">
        <button type="button" className="btn" disabled={!ctx.controller.canEdit || row.last_reviewed_at === today} onClick={() => ctx.controller.edit(itemId, "last_reviewed_at", today)}>Mark reviewed</button>
        <span className="muted">{reviewed ? `Last reviewed ${reviewed}` : "Not reviewed yet"}</span>
      </div>
    </section>
  );
}

export type HealthSuggestion = { health: string; reasons: string[] };
/** Shows a suggested health with the reasons in words, and Apply and Dismiss. Nothing is suggested before phase 3. */
export function SuggestionBanner({ suggestion, onApply, onDismiss }: { suggestion: HealthSuggestion | null; onApply?: () => void; onDismiss?: () => void }) {
  if (!suggestion) return null;
  return (
    <div className="ip-suggestion" role="status">
      <strong>Suggested health: {suggestion.health}</strong>
      <p>{suggestion.reasons.join(" ")}</p>
      <button type="button" className="btn" onClick={onApply}>Apply</button> <button type="button" className="btn" onClick={onDismiss}>Dismiss</button>
    </div>
  );
}
