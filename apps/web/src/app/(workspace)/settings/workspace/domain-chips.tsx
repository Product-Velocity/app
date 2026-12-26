"use client";

import { useId, useState } from "react";
import { addDomains, domainsToField, removeDomain } from "@/lib/domain-chips";

/**
 * The authorized email domains as chips (issue #784). Enter, comma, space or leaving the box adds what was typed; a paste of several works too.
 * The chips travel in one hidden field, so the save action reads them as before. Each saved chip says whether the domain
 * works: it does only while an active admin has a confirmed address there (issue #810).
 */
export function DomainChips({ initial, states, disabled, onChange }: { initial: string[]; states: Record<string, boolean>; disabled: boolean; onChange: () => void }) {
  const id = useId();
  const [domains, setDomains] = useState(initial);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const commit = (text: string) => {
    const r = addDomains(domains, text);
    if (r.error) { setError(r.error); return; }
    setError(null);
    if (r.domains !== domains) { setDomains(r.domains); onChange(); }
    setDraft("");
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label htmlFor={`${id}-in`}>Authorized email domains</label>
      <input type="hidden" name="domains" value={domainsToField(domains)} />
      {domains.length > 0 ? (
        <ul className="chip-list" aria-label="Authorized email domains">
          {domains.map((d) => (
            <li key={d} className="chip">
              <span>{d}</span>
              <span className="muted"> · {d in states ? (states[d] ? "active" : "no admin there yet") : "save to check"}</span>
              {!disabled && <button type="button" className="chip-remove" aria-label={`Remove ${d}`} onClick={() => { setDomains(removeDomain(domains, d)); setError(null); onChange(); }}>×</button>}
            </li>
          ))}
        </ul>
      ) : <p className="muted">No domains yet.</p>}
      {!disabled && (
        <input
          id={`${id}-in`}
          value={draft}
          placeholder="Add a domain, for example acme.com"
          aria-describedby={`${id}-help`}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          onChange={(e) => { setDraft(e.target.value); if (error) setError(null); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "," || e.key === " ") { e.preventDefault(); commit(draft); } else if (e.key === "Backspace" && draft === "" && domains.length > 0) { setDomains(domains.slice(0, -1)); onChange(); } }}
          onBlur={() => commit(draft)}
          onPaste={(e) => { const t = e.clipboardData.getData("text"); if (/[\s,;]/.test(t.trim())) { e.preventDefault(); commit(t); } }}
        />
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <p id={`${id}-help`} className="hint">
        Who may join with a confirmed address at one of these domains is set by the switches below. A domain works only while an active admin of this workspace has a confirmed address at it; an admin can add theirs under Account, Linked emails.
        Free email providers are not accepted.
      </p>
    </div>
  );
}
