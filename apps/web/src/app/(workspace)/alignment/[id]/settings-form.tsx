"use client";

import Link from "next/link";
import { VOTER_FIELDS } from "@/lib/voter-card";
import { useActionState, useId, useState } from "react";
import { METHODS, groupsToText, type Group } from "@/lib/alignment";
import { saveSettings, type FormState } from "../actions";

export type EditableSession = {
  id: string;
  name: string;
  method: string;
  groups: Group[];
  weighting: string;
  excluded: string[];
  coinsTotal: number;
  coinsMax: number;
  showResults: boolean;
  showGroupResult: boolean;
  retention: number;
  closesAt: string | null;
  voterFields: string[];
  useBrand: boolean;
  consentRequired: boolean;
  namesAck: boolean;
};

export type SaveSettingsAction = (prev: FormState, form: FormData) => Promise<FormState>;

const local = (iso: string | null) => (iso ? new Date(iso).toLocaleString("sv-SE", { hour12: false }).replace(" ", "T").slice(0, 16) : "");

/** Step 1: Draft setup. Everything is read-only once the session has opened. */
export function SettingsForm({
  session,
  locked,
  brandAvailable,
  onNext,
  saveAction = saveSettings,
}: {
  session: EditableSession;
  locked: boolean;
  brandAvailable: boolean;
  onNext?: () => void;
  saveAction?: SaveSettingsAction;
}) {
  const uid = useId();
  const [dirty, setDirty] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, f) => {
    const res = await saveAction(prev, f);
    if (res?.ok) setDirty(false);
    return res;
  }, null);
  const [consent, setConsent] = useState(session.consentRequired);
  const [method, setMethod] = useState(session.method);
  const [groupsText, setGroupsText] = useState(groupsToText(session.groups));

  const seen = new Set<string>();
  const parsedGroups: { id: string; name: string }[] = [];
  for (const raw of groupsText.split(/\r?\n/)) {
    const name = raw.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!name) continue;
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group";
    if (seen.has(id)) continue;
    seen.add(id);
    parsedGroups.push({ id, name });
  }

  return (
    <form
      onChange={() => setDirty(true)}
      action={(f) => {
        const raw = String(f.get("closes_at") ?? "");
        f.set("closes_at_iso", raw ? new Date(raw).toISOString() : "");
        action(f);
      }}
      className="stack"
    >
      <input type="hidden" name="id" value={session.id} />
      {locked && (
        <p className="notice">
          The settings of an open or closed session are locked so everyone votes on the same rules. Start a new session if you need different settings.
        </p>
      )}
      <fieldset disabled={locked} className="stack">
        <div className="card stack">
          <h2 className="al-sec-title">Session &amp; timing</h2>
          <div className="al-form-grid">
            <div className="field">
              <label htmlFor={`${uid}-name`}>Name</label>
              <input id={`${uid}-name`} name="name" defaultValue={session.name} maxLength={120} required />
            </div>
            <div className="field">
              <label htmlFor={`${uid}-method`}>Voting method</label>
              <select id={`${uid}-method`} name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="hint">{METHODS.find((m) => m.value === method)?.help}</p>
          {method === "coins" ? (
            <div className="al-form-grid">
              <div className="field">
                <label htmlFor={`${uid}-coins-total`}>Coins per person</label>
                <input id={`${uid}-coins-total`} name="coins_total" type="number" min={10} max={1000} defaultValue={session.coinsTotal} />
              </div>
              <div className="field">
                <label htmlFor={`${uid}-coins-max`}>Most on one initiative</label>
                <input id={`${uid}-coins-max`} name="coins_max" type="number" min={1} max={1000} defaultValue={session.coinsMax} />
              </div>
            </div>
          ) : (
            <>
              <input type="hidden" name="coins_total" value={session.coinsTotal} />
              <input type="hidden" name="coins_max" value={session.coinsMax} />
            </>
          )}
          <div className="al-form-grid">
            <div className="field">
              <label htmlFor={`${uid}-closes`}>Closes at (optional, your time zone)</label>
              <input id={`${uid}-closes`} name="closes_at" type="datetime-local" defaultValue={local(session.closesAt)} />
            </div>
            <div className="field">
              <label htmlFor={`${uid}-retention`}>Keep personal data for (months after closing)</label>
              <input id={`${uid}-retention`} name="retention" type="number" min={1} max={120} defaultValue={session.retention} />
            </div>
          </div>
        </div>

        <div className="card stack">
          <h2 className="al-sec-title">Groups &amp; scoring</h2>
          <div className="al-split">
            <div className="stack">
              <div className="field">
                <label htmlFor={`${uid}-groups`}>Groups (one per line: role, region, customer type…)</label>
                <textarea id={`${uid}-groups`} name="groups" rows={4} value={groupsText} onChange={(e) => setGroupsText(e.target.value)} />
              </div>
              {parsedGroups.length > 0 && (
                <div className="al-group-chips" aria-live="polite">
                  <span className="hint">{parsedGroups.length} {parsedGroups.length === 1 ? "group" : "groups"}:</span>
                  {parsedGroups.map((g) => (
                    <span key={g.id} className="al-group-chip">{g.name}</span>
                  ))}
                </div>
              )}
              <p className="hint">A group with fewer than 5 voters is merged into &ldquo;Other&rdquo; and shown only when that has 5 or more.</p>
            </div>
            <div className="stack">
              <div className="field">
                <label htmlFor={`${uid}-weighting`}>Weighting of groups in the joint score</label>
                <select id={`${uid}-weighting`} name="weighting" defaultValue={session.weighting}>
                  <option value="equal">Equal: every group counts the same</option>
                  <option value="headcount">By headcount: bigger groups count more</option>
                </select>
              </div>
              <label className="check">
                <input type="checkbox" name="show_results" defaultChecked={session.showResults} />
                <span>Participants may see the anonymous results after the session closes</span>
              </label>
              <div className="al-check-item">
                <input type="hidden" name="group_result_present" value="1" />
                <label className="check">
                  <input type="checkbox" name="show_group_result" defaultChecked={session.showGroupResult} />
                  <span>Show each group its own result, even a small one</span>
                </label>
                <p className="hint">
                  Off by default. Normally a group with fewer than 5 voters is never shown on its own. With this on, after the session closes a participant sees the result of their own group (never another group&apos;s), so in a group of 1 or 2 people it is their own answer or nearly. The joint result and the names rules do not change. Voters who accept wording first are told about it.
                </p>
              </div>
              {parsedGroups.length > 1 && (
                <fieldset className="stack">
                  <legend>Leave out of the joint score</legend>
                  {parsedGroups.map((g) => (
                    <label key={g.id} className="check">
                      <input type="checkbox" name="excluded" value={g.id} defaultChecked={session.excluded.includes(g.id)} />
                      <span>{g.name}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          </div>
        </div>

        <div className="card stack">
          <fieldset className="stack">
            <legend className="al-sec-title">Pills shown on each initiative</legend>
            <p className="hint">
              Voters always see each initiative&apos;s name, full summary and value proposition. Ticked fields appear as pills directly below the title (frozen when the session opens).
            </p>
            <input type="hidden" name="voter_fields_present" value="1" />
            {VOTER_FIELDS.map((f) => (
              <label key={f.key} className="check">
                <input type="checkbox" name="voter_fields" value={f.key} defaultChecked={session.voterFields.includes(f.key)} />
                <span>
                  {f.label}
                  {f.commercial && <span className="muted"> (commercial: voters will see the number)</span>}
                </span>
              </label>
            ))}
          </fieldset>

          <hr className="al-divider" />

          <fieldset className="stack">
            <legend className="al-sec-title">Branding &amp; voter consent</legend>
            <input type="hidden" name="voting_options_present" value="1" />
            <div className="al-check-item">
              <label className="check">
                <input type="checkbox" name="use_brand" defaultChecked={session.useBrand} />
                <span>Use our company brand on this vote</span>
              </label>
              <p className="hint">
                {brandAvailable ? (
                  "Voters see your logo and colours, and no Product Velocity branding, on the screens and in the emails."
                ) : (
                  <>
                    Your brand is not confirmed or switched on for voting yet (<Link href="/settings/company-profile">Company profile, Brand</Link>), so voters see the Product Velocity look.
                  </>
                )}
              </p>
            </div>
            <div className="al-check-item">
              <label className="check">
                <input type="checkbox" name="consent_required" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>Ask voters to accept before they vote</span>
              </label>
              <p className="hint">
                Off by default: a vote inside your company is covered by your own policies, so voters just press Start voting. Turn it on if you invite people from outside the company; they then read and accept the wording before voting.
              </p>
            </div>
            {!consent && (
              <div className="al-check-sub">
                <label className="check">
                  <input type="checkbox" name="names_ack" defaultChecked={session.namesAck} />
                  <span>I confirm our company&apos;s own policy covers this vote, including that admins and Creators can see who voted what</span>
                </label>
                <p className="hint">Without this, Creators cannot open who voted what on this session. Admins always can, with a reason that is logged.</p>
              </div>
            )}
          </fieldset>
        </div>
      </fieldset>

      <div className="al-step-foot">
        <div className="al-step-foot-left">
          {!locked && (
            <button className="btn btn-primary" type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save settings"}
            </button>
          )}
          {!locked && dirty && <span className="muted" role="status">Unsaved changes</span>}
          {!dirty && state?.ok && <span role="status" className="success">{state.ok}</span>}
          {state?.error && <span role="alert" className="error">{state.error}</span>}
        </div>
        {onNext && (
          <div className="al-step-foot-right">
            <button type="button" className="btn" onClick={onNext}>
              Next: Preview →
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
