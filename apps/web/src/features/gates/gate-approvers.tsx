"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { GATE_IDS, GATES, gateTitle, type GateId } from "@pv/domain";
import { createClient } from "@/lib/supabase/browser";
import { SupabaseGateSource, type Approvers, type Decider, type GateSource } from "./gate-source";
import { alwaysNote, changedGates, splitDeciders } from "./approver-matrix";

/**
 * Settings, Workspace: who can decide each gate (issue #777). Admins and anyone with the Approver permission can decide every gate, so they are one note;
 * the matrix is for everyone else, one row per person and one column per gate, with a single Save. Claude, service accounts and staff never can (CLAUDE.md rules 3 and 10).
 */
export function GateApproversView({ source, canEdit }: { source: GateSource; canEdit: boolean }) {
  const [deciders, setDeciders] = useState<Decider[] | null>(null);
  const [loaded, setLoaded] = useState<Approvers>({ A: [], B: [], C: [] });
  const [lists, setLists] = useState<Approvers>({ A: [], B: [], C: [] });
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  useEffect(() => {
    let off = false;
    Promise.all([source.loadDeciders(), source.loadApprovers()]).then(([d, a]) => { if (!off) { setDeciders(d); setLoaded(a); setLists(a); } }, (e: Error) => { if (!off) setError(e.message); });
    return () => { off = true; };
  }, [source]);

  const split = useMemo(() => splitDeciders(deciders ?? []), [deciders]);
  const note = alwaysNote(split.always);
  const dirty = changedGates(loaded, lists);
  const toggle = (gate: GateId, userId: string) => { setStatus("idle"); setLists((l) => ({ ...l, [gate]: l[gate].includes(userId) ? l[gate].filter((x) => x !== userId) : [...l[gate], userId] })); };
  const save = async () => {
    setError(null);
    setStatus("saving");
    for (const g of dirty) {
      const r = await source.setApprovers(g, lists[g]);
      if (!r.ok) { setError(r.error); setStatus("idle"); return; }
    }
    setLoaded(lists);
    setStatus("saved");
  };

  if (error && !deciders) return <p role="alert" className="error">{error}</p>;
  if (!deciders) return <p role="status" className="muted">Loading…</p>;
  return (
    <section aria-labelledby={`${id}-h`} className="card stack gate-approvers">
      <h2 id={`${id}-h`}>Who can decide a gate</h2>
      <p className="muted">Admins can decide every gate, and so can anyone with the Approver permission (set it under Members). Tick the gates other people may decide. An approver may approve their own request. Claude and service accounts never can.</p>
      {note && <p data-testid="gate-always">{note}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {split.matrix.length === 0 ? <p className="muted">Everyone who could decide a gate already can. Add people under Members to give them a single gate.</p> : (
        <div className="table-wrap">
          <table className="data-table" data-testid="gate-matrix">
            <caption className="visually-hidden">Who may decide each gate</caption>
            <thead>
              <tr>
                <th scope="col">Person</th>
                {GATE_IDS.map((g) => <th key={g} scope="col" title={GATES[g].question}>{gateTitle(g)}</th>)}
              </tr>
            </thead>
            <tbody>
              {split.matrix.map((p) => (
                <tr key={p.user_id}>
                  <th scope="row">{p.email}</th>
                  {GATE_IDS.map((g) => (
                    <td key={g}>
                      <input type="checkbox" aria-label={`${p.email} may decide ${gateTitle(g)}`} checked={lists[g].includes(p.user_id)} disabled={!canEdit} onChange={() => toggle(g, p.user_id)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && split.matrix.length > 0 && (
        <div className="row-form">
          <button type="button" className="btn btn-primary" disabled={dirty.length === 0 || status === "saving"} onClick={() => void save()}>Save gate approvers</button>
          <span role="status" className="muted">{status === "saved" ? "Saved" : dirty.length > 0 ? "Unsaved changes" : ""}</span>
        </div>
      )}
      {!canEdit && <p className="muted">Only an admin can change this.</p>}
    </section>
  );
}

export function GateApprovers({ tenantId, canEdit }: { tenantId: string; canEdit: boolean }) {
  const source = useMemo(() => new SupabaseGateSource(createClient(), tenantId), [tenantId]);
  return <GateApproversView source={source} canEdit={canEdit} />;
}
