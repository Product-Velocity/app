"use client";

import { useActionState, useState } from "react";
import { saveWorkspace, type WorkspaceState } from "./actions";
import { DomainChips } from "./domain-chips";

export type WorkspaceValues = { name: string; country: string; currency: string; timeZone: string; domains: string; restrictInvites: boolean; autoJoin: boolean; requireStrong: boolean; trustProvider: boolean; companyUrl: string };

/**
 * Settings, Workspace, General & access (issue #784): two titled cards, one Save. Same fields and the same save action as before; only the layout, the domain chips
 * and the "Unsaved changes / Saved" line are new.
 */
export function WorkspaceForm({ values, countries, currencies, timeZones, canEdit, domainStates }: { values: WorkspaceValues; countries: string[]; currencies: string[]; timeZones: string[]; canEdit: boolean; domainStates: Record<string, boolean> }) {
  const [state, action, pending] = useActionState<WorkspaceState, FormData>(saveWorkspace, null);
  // an edit is "unsaved" only until the next save result arrives: remember which result was current when the person edited
  const [editedOn, setEditedOn] = useState<{ on: WorkspaceState } | null>(null);
  const dirty = editedOn !== null && editedOn.on === state;
  const touch = () => setEditedOn({ on: state });
  const initialDomains = values.domains.split(",").map((d) => d.trim()).filter(Boolean);
  return (
    <form action={action} className="stack" onChange={touch}>
      <section className="card stack" aria-labelledby="ws-profile-title">
        <h2 id="ws-profile-title">Organization profile</h2>
        <div className="al-form-grid">
          <div className="field">
            <label htmlFor="ws-name">Organization name</label>
            <input id="ws-name" name="name" defaultValue={values.name} maxLength={120} required disabled={!canEdit} />
          </div>
          <div className="field">
            <label htmlFor="ws-company-url">Company website</label>
            <input id="ws-company-url" name="company_url" inputMode="url" defaultValue={values.companyUrl} maxLength={300} placeholder="yourcompany.com" disabled={!canEdit} aria-describedby="ws-company-url-help" />
          </div>
        </div>
        <p id="ws-company-url-help" className="hint">Optional. Claude reads the website to learn what your company does; the result is a draft you confirm under Company profile. Separate from the authorized email domains.</p>
        <div className="al-form-grid-3">
          <div className="field">
            <label htmlFor="ws-country">Country</label>
            <input id="ws-country" name="country" list="ws-country-list" defaultValue={values.country} maxLength={80} disabled={!canEdit} />
            <datalist id="ws-country-list">{countries.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div className="field">
            <label htmlFor="ws-currency">Currency</label>
            <input id="ws-currency" name="currency" list="ws-currency-list" defaultValue={values.currency} maxLength={3} style={{ textTransform: "uppercase" }} disabled={!canEdit} />
            <datalist id="ws-currency-list">{currencies.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <div className="field">
            <label htmlFor="ws-tz">Time zone</label>
            <input id="ws-tz" name="time_zone" list="ws-tz-list" defaultValue={values.timeZone} maxLength={64} disabled={!canEdit} />
            <datalist id="ws-tz-list">{timeZones.map((z) => <option key={z} value={z} />)}</datalist>
          </div>
        </div>
      </section>

      <section className="card stack" aria-labelledby="ws-domains-title">
        <h2 id="ws-domains-title">Domain &amp; sign-up rules</h2>
        <DomainChips initial={initialDomains} states={domainStates} disabled={!canEdit} onChange={touch} />
        <div className="al-check-item">
          <label className="check">
            <input type="checkbox" name="auto_join" defaultChecked={values.autoJoin} disabled={!canEdit} aria-describedby="ws-autojoin-help" />
            {" "}People at authorized domains join automatically as Viewer
          </label>
          <p id="ws-autojoin-help" className="hint">
            On: someone who confirms an address at one of the domains, with a link or code we email them, gets in as a Viewer straight away, and your admins are emailed to set other rights in Members.
            Off: they appear in Members as Requested Access and get nothing until you approve them (your admins are emailed then too).
          </p>
        </div>
        <div className="al-check-item">
          <label className="check">
            <input type="checkbox" name="restrict_invites" defaultChecked={values.restrictInvites} disabled={!canEdit} aria-describedby="ws-restrict-help" />
            {" "}Restrict invites to authorized domains
          </label>
          <p id="ws-restrict-help" className="hint">
            Off: you can invite anyone, for example a consultant who works with several companies. On: invitations to addresses outside the domains are refused.
          </p>
        </div>
      </section>

      <section className="card stack" aria-labelledby="ws-signin-title">
        <h2 id="ws-signin-title">Sign-in security</h2>
        <p className="muted">Admins and approvers always need a strong sign-in: a passkey, or an authenticator app. They get 14 days to set it up.</p>
        <div className="al-check-item">
          <label className="check">
            <input type="checkbox" name="require_strong" defaultChecked={values.requireStrong} disabled={!canEdit} aria-describedby="ws-strong-help" />
            {" "}Require it for everybody in this workspace
          </label>
          <p id="ws-strong-help" className="hint">
            On: everybody else gets 14 days too, counted from today or from the day they join, and sees the date in the app. After that they add a passkey or an app before they can go on. Nobody loses their account.
          </p>
        </div>
        <div className="al-check-item">
          <label className="check">
            <input type="checkbox" name="trust_provider" defaultChecked={values.trustProvider} disabled={!canEdit} aria-describedby="ws-provider-help" />
            {" "}Accept Google and GitHub as strong enough
          </label>
          <p id="ws-provider-help" className="hint">
            Switch this on only if your company requires two-factor sign-in in Google or GitHub itself: we cannot see whether it was used. Somebody who is also in a workspace that does not accept it still needs a passkey or an app.
          </p>
        </div>
      </section>

      {state?.error && <p role="alert" className="error">{state.error}</p>}
      {canEdit && (
        <div className="al-step-foot">
          <div className="al-step-foot-left">
            <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
            <span role="status" className="muted">{pending ? "" : dirty ? "Unsaved changes" : state?.saved ? "Saved" : ""}</span>
          </div>
        </div>
      )}
    </form>
  );
}
