import type { ReactNode } from "react";
import { SettingsHeader } from "@/components/settings-header";
import { SettingRow } from "../../(workspace)/account/setting-row";
import { setAdminLevel, setDefaultLevel, setPlatformAdmin } from "../actions";

export const ACCESS_TABS = [{ id: "access", label: "Access" }, { id: "log", label: "Change log" }] as const;
type AdminLine = { id: string; name: string; email: string; level: string | null };
type LogLine = { id: number; when: string; who: string; email: string; what: string; from: string; to: string };
const word = (level: string) => (level === "read_only" ? "Read-only" : "Read & write");

/** Access settings of the platform (R-111): the default, each admin, and the log of changes, in the settings pattern (issue #833). */
export function AccessView({ tab, defaultLevel, admins, selfId, log, notice }: { tab: (typeof ACCESS_TABS)[number]["id"]; defaultLevel: string; admins: AdminLine[]; selfId: string; log: LogLine[]; notice: ReactNode }) {
  return (
    <div className="page-narrow settings-page">
      <SettingsHeader title="Access settings" base="/platform/settings" tabs={ACCESS_TABS} current={tab} facts={[`Default: ${word(defaultLevel).toLowerCase()}`, `${admins.length} platform ${admins.length === 1 ? "admin" : "admins"}`]} />
      {notice}
      {tab === "access" && (
        <>
          <section className="card stack" aria-labelledby="ac-default">
            <h2 id="ac-default">Default access</h2>
            <p className="muted">What platform admins may do inside a customer account. Read-only is enforced by the server.</p>
            <SettingRow title="Platform default" value={word(defaultLevel)} action="Change">
              <form action={setDefaultLevel} className="row-form">
                <label className="field"><span>Default access</span>
                  <select name="level" defaultValue={defaultLevel} data-testid="default-level-select"><option value="read_write">Read &amp; write</option><option value="read_only">Read-only</option></select>
                </label>
                <button className="btn btn-primary" type="submit">Save</button>
              </form>
            </SettingRow>
            <p className="hint">One account can be limited to read-only for every platform admin, from the All accounts page.</p>
          </section>
          <section className="card stack" aria-labelledby="ac-admins">
            <h2 id="ac-admins">Platform admins</h2>
            <div className="setting-rows">
              {admins.map((a) => (
                <SettingRow key={a.id} title={a.name} action="Change" value={<>{a.level ? word(a.level) : `${word(defaultLevel)} (default)`}{a.id === selfId && <> <span className="pill tone-neutral">You</span></>}<span className="hint setting-note">{a.email}</span></>}>
                  <div className="row-form">
                    <form action={setAdminLevel} className="row-form">
                      <input type="hidden" name="user" value={a.id} />
                      <label className="field"><span>Access</span>
                        <select name="level" defaultValue={a.level ?? "default"} aria-label={`Access of ${a.email}`}>
                          <option value="default">Follow the default ({word(defaultLevel).toLowerCase()})</option><option value="read_write">Read &amp; write</option><option value="read_only">Read-only</option>
                        </select>
                      </label>
                      <button className="btn btn-primary" type="submit">Save</button>
                    </form>
                    {a.id !== selfId && (
                      <form action={setPlatformAdmin}><input type="hidden" name="email" value={a.email} /><input type="hidden" name="active" value="false" /><button className="btn btn-danger-quiet" type="submit" aria-label={`Remove ${a.email} as platform admin`}>Remove as platform admin</button></form>
                    )}
                  </div>
                </SettingRow>
              ))}
            </div>
            <form action={setPlatformAdmin} className="row-form">
              <label className="field"><span>Add a platform admin by email</span><input name="email" type="email" required maxLength={254} /></label>
              <input type="hidden" name="active" value="true" />
              <button className="btn" type="submit">Add</button>
            </form>
          </section>
        </>
      )}
      {tab === "log" && (
        <section className="card stack" aria-labelledby="ac-log">
          <h2 id="ac-log">Change log</h2>
          {log.length === 0 ? <p className="muted">No changes yet.</p> : (
            <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="ac-log">
              <table className="data-table" data-testid="config-log">
                <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">From</th><th scope="col">To</th></tr></thead>
                <tbody>{log.map((r) => <tr key={r.id}><td>{r.when}</td><td>{r.who}<span className="hint setting-note">{r.email}</span></td><td>{r.what}</td><td>{r.from}</td><td>{r.to}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
