"use client";

import { useEffect, useId, useState } from "react";
import { RULE_LABEL, type IncomingRule, type IncomingSource } from "./types";

/** The saved rules for new arrivals (R-024), kept in Settings since the Sync screen took over the list (#808 slice 4). Only admins change them. */
export function IncomingRules({ source, canAdmin }: { source: IncomingSource; canAdmin: boolean }) {
  const [rules, setRules] = useState<IncomingRule[] | null>(null);
  const [connectionId, setConnectionId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  const id = useId();
  useEffect(() => {
    let live = true;
    source.load().then((r) => { if (live) { setRules(r.rules); setConnectionId(r.connectionId); } }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [source, reads]);

  const add = async (form: FormData) => {
    const kind = String(form.get("kind")) as IncomingRule["kind"];
    const value = String(form.get("value") ?? "").trim();
    if (!value) return;
    const r = await source.addRule(connectionId, kind, value);
    if (!r.ok) { setError(r.error); return; }
    setError(null); setMessage("Rule saved. It applies to issues that arrive from now on; it never changes issues already here.");
    setReads((n) => n + 1);
  };
  const remove = async (rule: string) => { const r = await source.removeRule(rule); setError(r.ok ? null : r.error); setReads((n) => n + 1); };

  return (
    <section className="incoming-rules" id="rules" aria-labelledby={`${id}-rules`}>
      <h2 id={`${id}-rules`}>Rules for future arrivals</h2>
      <p className="muted">A rule applies only to issues that arrive from now on: when one appears for the first time and matches, it is ignored instead of waiting in Not pulled. A rule never changes issues that are already here, nor initiatives already pulled in, and it never pulls anything in. Several rules work as “any of these”.</p>
      {error && <div role="alert" className="error">{error}</div>}
      <p role="status">{message}</p>
      {rules === null ? <p role="status" className="muted">Loading the rules…</p> : rules.length === 0 && <p className="muted">No rules yet.</p>}
      <ul>
        {(rules ?? []).map((r) => (
          <li key={r.id}>{RULE_LABEL[r.kind]} <strong>{r.value}</strong> → Ignore {canAdmin && <button type="button" className="link-button" aria-label={`Remove the rule ${RULE_LABEL[r.kind]} ${r.value}`} onClick={() => void remove(r.id)}>Remove</button>}</li>
        ))}
      </ul>
      {canAdmin && (
        <form action={(f) => void add(f)} className="row-form">
          <select name="kind" aria-label="Rule kind" defaultValue="type"><option value="type">Issue type is</option><option value="label">Label is</option><option value="repo">Repository is</option></select>
          <input name="value" aria-label="Rule value" placeholder="Bug, support, Acme/ops…" maxLength={120} required />
          <span>→ Ignore</span>
          <button type="submit" className="btn">Add rule</button>
        </form>
      )}
      {!canAdmin && <p className="muted">Only admins change the rules.</p>}
    </section>
  );
}
