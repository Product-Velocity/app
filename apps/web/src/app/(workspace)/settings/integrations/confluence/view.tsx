import type { ReactNode } from "react";
import Link from "next/link";
import { SettingsHeader } from "@/components/settings-header";
import { CONFLUENCE_OPTIONAL, CONFLUENCE_REQUIRED, CONFLUENCE_SCOPES } from "@/lib/atlassian/oauth";
import { SettingRow } from "../../../account/setting-row";
import { disconnectConfluence, startConfluenceConnect, testConfluence } from "./actions";
import { PendingButton } from "./confluence-buttons";

const WHAT: Record<string, string> = { "read:space:confluence": "See which spaces exist", "read:page:confluence": "Read a page (its text and version)", "write:page:confluence": "Create and update pages", "read:folder:confluence": "See folders", "read:hierarchical-content:confluence": "See what sits under a page or folder" };

export type ConfluenceConnection = { id: string; sites: string[]; scopes: string; state: "connected" | "reconnect_needed"; since: string };

/** Settings, Integrations, Confluence: the same status header as GitHub and Jira, then the connection and what it may do in plain words (issue #833). */
export function ConfluenceView({ connection: c, canAdmin, configured, outcome }: { connection: ConfluenceConnection | null; canAdmin: boolean; configured: boolean; outcome: ReactNode }) {
  const granted = new Set((c?.scopes ?? "").split(/\s+/));
  const missing = c ? CONFLUENCE_REQUIRED.filter((s) => !granted.has(s)) : [];
  const noFolders = c ? CONFLUENCE_OPTIONAL.some((s) => !granted.has(s)) : false;
  const site = c ? c.sites.join(", ") || "Confluence" : "";
  return (
    <div className="page-narrow settings-page">
      <SettingsHeader
        title="Confluence" base="/settings/integrations/confluence"
        state={!c ? "Not connected" : c.state === "connected" ? "Connected" : "Sign in again needed"} tone={!c ? "off" : c.state === "connected" && missing.length === 0 ? "ok" : "warn"}
        facts={c ? [site] : []}
      />
      <p className="muted">Publish a document to a Confluence page, and read a linked page. A page is written only after a person confirms a preview, and who can see a page never changes.</p>
      {!configured && <p role="alert" className="notice">Confluence is not set up for this deployment: the platform owner has to set the Atlassian app variables.</p>}
      {c?.state === "reconnect_needed" && <p role="alert" className="notice">Atlassian no longer accepts the saved sign-in. Reconnect to keep publishing; nothing else is lost.</p>}
      {missing.length > 0 && <p role="alert" className="notice">Some permissions are missing, so Confluence will refuse some requests. Reconnect and allow every permission; if Atlassian does not offer one, the Atlassian app has to include it first.</p>}
      {outcome}

      <section className="card stack" aria-labelledby="cf-connection">
        <h2 id="cf-connection">Connection</h2>
        {!c && (
          <>
            <p>Connect with an Atlassian account that sees only what should be used here: Product Velocity can reach whatever that account can reach.</p>
            {canAdmin && <form action={startConfluenceConnect}><PendingButton className="btn btn-primary" label="Connect Confluence" pendingLabel="Opening Atlassian…" disabled={!configured} /></form>}
          </>
        )}
        {c && (
          <div className="setting-rows">
            <SettingRow title="Site" value={<>{site}<span className="hint setting-note">Connected since {c.since}</span></>}>
              {canAdmin && <form action={testConfluence}><PendingButton label="Test connection" pendingLabel="Testing…" disabled={!configured || c.state !== "connected"} /></form>}
            </SettingRow>
            <SettingRow title="Sign-in" value={<>{c.state === "connected" ? "Accepted by Atlassian" : "No longer accepted"}<span className="hint setting-note">Reconnecting signs in again and keeps everything.</span></>}>
              {canAdmin && <form action={startConfluenceConnect}><PendingButton className={c.state === "connected" ? "btn" : "btn btn-primary"} label="Reconnect" pendingLabel="Opening Atlassian…" disabled={!configured} /></form>}
            </SettingRow>
            {canAdmin && (
              <SettingRow title="Disconnect" value={<>Deletes the saved sign-in<span className="hint setting-note">Publishing and reading stop until you connect again. Published pages and their records stay.</span></>}>
                <form action={disconnectConfluence}><input type="hidden" name="id" value={c.id} /><PendingButton className="btn btn-danger-quiet" label="Disconnect Confluence" pendingLabel="Disconnecting…" /></form>
              </SettingRow>
            )}
          </div>
        )}
        {!canAdmin && <p className="muted">Only a workspace admin can connect or change this.</p>}
        <p className="hint">Jira has its own connection and is not affected. <Link href="/settings/integrations/jira">Jira settings</Link></p>
      </section>

      {c && (
        <section className="card stack" aria-labelledby="cf-may">
          <h2 id="cf-may">What it may do</h2>
          <ul className="grant-list">
            {[...CONFLUENCE_REQUIRED, ...CONFLUENCE_OPTIONAL].map((s) => {
              const optional = !(CONFLUENCE_REQUIRED as readonly string[]).includes(s);
              return <li key={s}><span>{WHAT[s] ?? s}{optional && <span className="muted"> (optional)</span>}</span><span className={granted.has(s) ? "status-pill status-ok" : `status-pill ${optional ? "status-off" : "status-warn"}`}>{granted.has(s) ? "Allowed" : optional ? "Not allowed" : "Missing"}</span></li>;
            })}
          </ul>
          {missing.length === 0 && noFolders && <p className="muted">Pages kept in Confluence folders are not listed. Reconnect to allow it.</p>}
        </section>
      )}

      {canAdmin && (
        <details className="card">
          <summary>Technical details for the Atlassian app</summary>
          <p className="muted">In the Atlassian developer console, under Permissions, Confluence API, the app must include these permissions, or Atlassian refuses the sign-in. You approve them on Atlassian&rsquo;s screen.</p>
          <ul>{CONFLUENCE_SCOPES.filter((s) => s !== "offline_access").map((s) => <li key={s}><code>{s}</code>{WHAT[s] && <span className="muted"> · {WHAT[s]}</span>}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
