"use client";
import { useEffect, useState } from "react";
import { agreementText, decisionText, placeLabel, type CrowdRow, type RankDecision } from "@pv/domain";
import type { PortfolioController } from "./controller";
import { FIELD_BY_KEY } from "@pv/domain";
import { FieldRow, type FieldCtx } from "./item-fields";
import { PanelBlock, PanelSection, Tiles } from "./panel-section";
import { METHODS } from "@/lib/alignment";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const methodName = (m: CrowdRow["method"]) => METHODS.find((x) => x.value === m)?.label ?? m;

/**
 * The Alignment tab of the item panel (issue #393): what the crowd said about this initiative in closed alignment sessions.
 * Aggregates only. The current result is the latest closed session; earlier ones stay as history. People who are not admins see a result
 * only when its session lets participants see results, so an empty tab does not mean nobody voted.
 * The panel gives this tab a key per initiative, so moving to another one starts from the loading state.
 */
export function AlignmentTab({ controller, itemId, ctx }: { controller: PortfolioController; itemId: string; ctx: FieldCtx }) {
  const [rows, setRows] = useState<CrowdRow[] | null>(null);
  const [decided, setDecided] = useState<RankDecision[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    controller.crowd(itemId).then((r) => { if (!cancelled) { setRows(r); setError(null); } }, (e: Error) => { if (!cancelled) setError(e.message); });
    // what admins decided and why (issue #397): the database gives it to admins only; a failure here must not hide the result
    controller.decisions(itemId).then((d) => { if (!cancelled) setDecided(d); }, () => undefined);
    return () => { cancelled = true; };
  }, [controller, itemId]);

  const states = (
    <PanelBlock n={2} title="Alignment state" note="Why, What, How and When. Also in the Overview details">
      <div className="ip-quick-grid">
        {(["why_state", "what_state", "how_state", "when_state"] as const).map((k) => { const row = controller.row(itemId); const f = FIELD_BY_KEY[k]; return row && f ? <FieldRow key={k} f={f} row={row} ctx={ctx} /> : null; })}
      </div>
    </PanelBlock>
  );
  if (error) return <p role="alert" className="pf-error">Could not load the alignment results: {error}</p>;
  if (!rows) return <p role="status" className="muted">Loading the alignment results…</p>;
  if (rows.length === 0) {
    return (
      <div className="ip-empty">
        <h3>Alignment</h3>
        <p className="muted">No alignment result to show yet. A result appears here when an alignment session that includes this initiative has closed. People who are not admins see it only if the session allows participants to see results.</p>
        {states}
      </div>
    );
  }
  const [current, ...earlier] = rows as [CrowdRow, ...CrowdRow[]];
  const decision = (sessionId: string) => {
    const d = decided.find((x) => x.sessionId === sessionId);
    return d ? <p className="ip-decision"><strong>Decision:</strong> {decisionText(d)} <em>Reason:</em> {d.reason}</p> : null;
  };
  return (
    <div className="ip-alignment">
      <PanelBlock n={1} tone="tint" title={`Current result · ${current.sessionName}, closed ${day(current.closedAt)}`}>
        <Tiles label="Current result" items={[
          { label: "Place in the vote", value: <>{placeLabel(current)} of {current.ofItems}{current.tied && <span className="muted"> (tied)</span>}</> },
          { label: "Score (top = 100)", value: current.score.toFixed(1) },
          { label: "People who voted", value: current.voters },
          { label: "Method", value: methodName(current.method) },
        ]} />
        <p className={current.contested ? "ip-contested" : "muted"}>{current.contested ? <strong>{agreementText(current)}</strong> : agreementText(current)}</p>
        {decision(current.sessionId)}
      </PanelBlock>
      {states}
      <div className="ip-block-head ip-all-head"><span className="ip-badge" aria-hidden="true">3</span><h3>Details</h3></div>
      <PanelSection title="Earlier sessions" summary={earlier.length === 0 ? "One session so far" : `${earlier.length} ${earlier.length === 1 ? "session" : "sessions"}`}>
        {earlier.length === 0 ? <p className="muted">This initiative has been in one session so far.</p> : (
          <ol className="ip-log">
            {earlier.map((r) => (
              <li key={r.sessionId}>
                <p><strong>{r.sessionName}</strong> <span className="muted">closed {day(r.closedAt)}</span></p>
                <p>Place {placeLabel(r)} of {r.ofItems} · score {r.score.toFixed(1)} · {r.voters} voted{r.contested ? " · contested" : ""}</p>
                {decision(r.sessionId)}
              </li>
            ))}
          </ol>
        )}
      </PanelSection>
      <PanelSection title="About these results" summary="Anonymous, advice only">
        <p className="muted">These are anonymous results: no names, and groups with fewer than 5 voters are never shown on their own. They are advice; a person decides the Stack Rank.</p>
      </PanelSection>
    </div>
  );
}
