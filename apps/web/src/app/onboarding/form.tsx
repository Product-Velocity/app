"use client";

import { useActionState } from "react";
import { createTenant, type OnboardingState } from "./actions";

export function CreateTenantForm({ suggestedDomain, countries, currencies, timeZones }: { suggestedDomain: string; countries: string[]; currencies: string[]; timeZones: string[] }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(createTenant, null);
  return (
    <form action={action} className="stack">
      <div className="field">
        <label htmlFor="name">Workspace name</label>
        <input id="name" name="name" maxLength={120} required autoFocus placeholder="Your company or team" />
      </div>
      <div className="field">
        <label htmlFor="company_url">Company website <span className="muted">(optional)</span></label>
        <input id="company_url" name="company_url" inputMode="url" maxLength={300} placeholder="yourcompany.com" autoComplete="url" aria-describedby="company-url-help" />
        <p id="company-url-help" className="hint">So Claude can learn about your company (what you do, who you serve, the words you use) and write in your language. You confirm what it finds.</p>
      </div>
      <div className="field">
        <label htmlFor="domains">Authorized email domains</label>
        <input id="domains" name="domains" defaultValue={suggestedDomain} placeholder="yourcompany.com" aria-describedby="domains-help" required={suggestedDomain !== ""} />
        <p id="domains-help" className="hint">
          Colleagues who confirm an address at one of these domains join as Viewer, or ask you first if you change that in Workspace settings. Only list your own company: a domain works once an admin has a confirmed address there.
          Separate several with commas. Free email providers such as gmail.com are not accepted.
          {suggestedDomain === "" && " You signed up with a personal address, so you can leave this empty and add a company domain later."}
        </p>
      </div>
      <details className="wizard-more">
        <summary>Regional settings <span className="muted">(country, currency, time zone)</span></summary>
        <div className="stack">
      <div className="field">
        <label htmlFor="country">Country</label>
        <input id="country" name="country" list="country-list" maxLength={80} autoComplete="country-name" />
        <datalist id="country-list">{countries.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className="field">
        <label htmlFor="currency">Currency</label>
        <input id="currency" name="currency" list="currency-list" maxLength={3} placeholder="EUR" style={{ textTransform: "uppercase" }} />
        <datalist id="currency-list">{currencies.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div className="field">
        <label htmlFor="time_zone">Time zone</label>
        <input id="time_zone" name="time_zone" list="tz-list" maxLength={64} placeholder="Europe/Madrid" defaultValue={typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : ""} />
        <datalist id="tz-list">{timeZones.map((z) => <option key={z} value={z} />)}</datalist>
      </div>
        </div>
      </details>
      {state?.error && (
        <p role="alert" className="error">
          {state.error}
        </p>
      )}
      <button className="btn btn-primary" type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create workspace and continue"}
      </button>
    </form>
  );
}
