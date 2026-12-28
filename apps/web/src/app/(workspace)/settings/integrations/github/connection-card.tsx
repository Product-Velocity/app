import Link from "next/link";
import { SettingRow } from "@/components/setting-row";
import type { ConnectionRow } from "@/lib/github/server";
import { confirmWithGithub, continueOnGithub, disconnectGithub, refreshRepositories } from "./actions";
import { ConnectForm } from "./forms";
import { STATE } from "./shared";

export type GithubConnection = Pick<ConnectionRow, "id" | "state" | "installation_id" | "account_login" | "expected_account"> & { repository_selection: string | null; epic_type_available: boolean | null; repositories_synced_at: string | null };

/** The GitHub connection, one line per thing with its button at the end: the same card as Jira and Confluence (issue #836). */
export function GithubConnectionCard({ connection: c, canAdmin }: { connection: GithubConnection | null; canAdmin: boolean }) {
  const waiting = c?.state === "requested" || c?.state === "waiting_approval" || c?.state === "installing";
  const live = c?.state === "connected" || c?.state === "suspended";
  return (
    <div className="card stack">
      <h2>Connection</h2>
      {!c && <p><strong>{STATE.disconnected}</strong></p>}
      {!c && canAdmin && <ConnectForm />}
      {c && (
        <div className="setting-rows">
          <SettingRow title="Account" value={<>{c.account_login ?? c.expected_account}<span className="hint setting-note">{STATE[c.state]}</span></>}>
            {canAdmin && c.installation_id !== null && <Link className="btn" href="/settings/integrations/github/test">Test connection</Link>}
          </SettingRow>
          {waiting && (
            <SettingRow title="Installation" value={<>Finish on GitHub{c.state === "installing" && c.installation_id !== null && <span className="hint setting-note">GitHub has the App installed. This page updates when GitHub confirms. If it does not within a minute, press Confirm with GitHub: it asks GitHub directly and does not need the App owner.</span>}</>}>
              {canAdmin && (
                <div className="setting-buttons">
                  {c.state === "installing" && c.installation_id !== null && <form action={confirmWithGithub}><button className="btn" type="submit">Confirm with GitHub</button></form>}
                  <form action={continueOnGithub.bind(null, c.id)}><button className="btn" type="submit">Open GitHub again</button></form>
                </div>
              )}
            </SettingRow>
          )}
          {c.state === "connected" && (
            <>
              <SettingRow title="Repositories" value={<>{c.repository_selection === "all" ? "All repositories" : "Selected repositories"}{c.repositories_synced_at && <span className="hint setting-note">Last read {new Date(c.repositories_synced_at).toLocaleString("en-GB")}</span>}</>}>
                {canAdmin && <form action={refreshRepositories}><button className="btn" type="submit">Refresh repositories</button></form>}
              </SettingRow>
              <SettingRow title="Issue type Epic" value={c.epic_type_available === null ? "Unknown (the App may not read issue types yet)" : c.epic_type_available ? "Available" : "Not available in this organisation; epics will use a label"} />
            </>
          )}
          {canAdmin && (
            <SettingRow title={live ? "Disconnect" : "Cancel"} value={live ? "Stops the connection with this GitHub account" : "Stops this request to connect"}>
              <form action={disconnectGithub}><button className={live ? "btn btn-danger-quiet" : "btn"} type="submit">{live ? "Disconnect GitHub" : "Cancel"}</button></form>
            </SettingRow>
          )}
        </div>
      )}
      {!canAdmin && <p className="muted">An admin can connect GitHub.</p>}
    </div>
  );
}
