import Link from "next/link";
import { assistantLabel, CLAUDE_CAN, CLAUDE_CANNOT, claudeMayWrite, detectAssistant, formatDate, setupGuides } from "@pv/domain";
import { SettingsHeader } from "@/components/settings-header";
import { ROLE_LABEL, type Role } from "@/lib/roles";
import { SettingRow } from "../../account/setting-row";
import { revokeConnection, setClaudeEnabled, setClaudeSingleOnly } from "./actions";
import { AssistantGuides } from "./assistant-guides";

const BASE = "/settings/claude";
const TABS = [{ id: "connect", label: "Connect" }, { id: "connections", label: "Your connections" }, { id: "rules", label: "Workspace rules" }] as const;
export type AiTab = (typeof TABS)[number]["id"];
/** The rules are the admin's section; everyone else has two. */
export const aiTabs = (isAdmin: boolean) => (isAdmin ? TABS : TABS.slice(0, 2));

export type ConnectionView = { id: string; clientId: string; clientName: string; /** the workspace, or for the admin's list the person */ who: string; createdAt: string; lastUsedAt: string | null; calls: number };

const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10), new Date()) : "never");
const calls = (n: number) => `${n} ${n === 1 ? "call" : "calls"}`;

export function AiHeader({ enabled, notMigrated, count, isAdmin, current }: { enabled: boolean; notMigrated: boolean; count: number; isAdmin: boolean; current: AiTab }) {
  return (
    <SettingsHeader
      title="Connect an AI assistant" base={BASE} tabs={aiTabs(isAdmin)} current={current}
      state={notMigrated ? "Not available" : enabled ? "On" : "Switched off"} tone={enabled && !notMigrated ? "ok" : "off"}
      facts={[count === 0 ? "You have no connections" : `You have ${count} ${count === 1 ? "connection" : "connections"}`]}
    />
  );
}

export function ConnectTab({ url, tenantName, role, enabled, isAdmin }: { url: string; tenantName: string; role: Role; enabled: boolean; isAdmin: boolean }) {
  return (
    <>
      {!enabled && (
        <p role="alert" className="notice">
          AI assistants are switched off for {tenantName}, so nobody can connect or use an existing connection.{" "}
          {isAdmin ? <Link href={`${BASE}?tab=rules`}>Switch them on under Workspace rules</Link> : "A workspace admin can switch them on."}
        </p>
      )}
      <section className="card stack" aria-labelledby="ai-setup">
        <h2 id="ai-setup">Set it up</h2>
        <p className="muted">Pick your assistant and follow its steps. It asks you to sign in to Product Velocity and to approve the connection.</p>
        <AssistantGuides url={url} guides={setupGuides(url)} />
        <p className="hint">Menu names in these products change. If a step looks different, look for &ldquo;custom connector&rdquo; or &ldquo;MCP server&rdquo;.</p>
      </section>
      <section className="card stack" aria-labelledby="ai-can">
        <h2 id="ai-can">What it can and cannot do</h2>
        <p className="muted">
          It works in {tenantName} as you, with your role ({ROLE_LABEL[role]}).{!claudeMayWrite(role) && " With that role it can read, not change."} Every change it makes is
          recorded with the assistant, the AI model it states and the connection it came from.
        </p>
        <div className="two-col">
          <div><h3>Can</h3><ul>{CLAUDE_CAN.map((t) => <li key={t}>{t}</li>)}</ul></div>
          <div><h3>Cannot</h3><ul>{CLAUDE_CANNOT.map((t) => <li key={t}>{t}</li>)}</ul></div>
        </div>
      </section>
    </>
  );
}

function ConnectionRows({ rows, own }: { rows: ConnectionView[]; own: boolean }) {
  return (
    <div className="setting-rows">
      {rows.map((c) => (
        <SettingRow key={c.id} title={own ? assistantLabel(detectAssistant(c.clientName)) : c.who} value={
          <>
            {own ? c.who : `${assistantLabel(detectAssistant(c.clientName))}`}
            <span className="hint setting-note">{c.clientName} · connected {day(c.createdAt)} · last used {day(c.lastUsedAt)} · {calls(c.calls)}</span>
          </>
        }>
          <form action={revokeConnection}>
            <input type="hidden" name="id" value={c.id} />
            {own && <><input type="hidden" name="client_id" value={c.clientId} /><input type="hidden" name="own" value="1" /></>}
            <button className="btn btn-danger-quiet" type="submit" aria-label={`Revoke ${c.clientName} ${own ? "in" : "for"} ${c.who}`}>Revoke</button>
          </form>
        </SettingRow>
      ))}
    </div>
  );
}

export function ConnectionsTab({ rows }: { rows: ConnectionView[] }) {
  return (
    <section className="card stack" aria-labelledby="ai-mine">
      <h2 id="ai-mine">Your connections</h2>
      {rows.length === 0 ? <p className="muted">You have no active connections. <Link href={BASE}>Connect an assistant</Link></p> : <ConnectionRows rows={rows} own />}
      <p className="muted">Revoking stops an assistant on its next call. You can connect it again at any time.</p>
    </section>
  );
}

export type Usage = { items: number; itemLimit: number; mb: number; mbLimit: number; calls: number };

export function RulesTab({ tenantName, enabled, singleOnly, notMigrated, hasSingleOnly, usage, others }: {
  tenantName: string; enabled: boolean; singleOnly: boolean; notMigrated: boolean; hasSingleOnly: boolean; usage: Usage; others: ConnectionView[];
}) {
  return (
    <>
      <section className="card stack" aria-labelledby="ai-rules">
        <h2 id="ai-rules">Rules for {tenantName}</h2>
        <div className="setting-rows">
          <SettingRow title="AI assistants" value={<>{enabled ? "Allowed" : "Switched off"}<span className="hint setting-note">{enabled ? "Switching this off stops every connection on its next call." : "Switching this on lets members connect their own assistant."}</span></>}>
            <form action={setClaudeEnabled}>
              {!enabled && <input type="hidden" name="enabled" value="on" />}
              <button className={enabled ? "btn btn-danger-quiet" : "btn btn-primary"} type="submit" disabled={notMigrated} aria-label={`Switch ${enabled ? "off" : "on"} AI assistants`}>{enabled ? "Switch off" : "Switch on"}</button>
            </form>
          </SettingRow>
          <SettingRow title="Several workspaces" value={<>{singleOnly ? `Only ${tenantName} on its own` : "Allowed together"}<span className="hint setting-note">
            {singleOnly
              ? `An assistant connected to ${tenantName} cannot reach another workspace in the same chat.`
              : `One assistant may read ${tenantName} and the person's other workspaces in one chat. Restrict it if this workspace is confidential; connections that cover other workspaces then stop working here.`}
          </span></>}>
            <form action={setClaudeSingleOnly}>
              {!singleOnly && <input type="hidden" name="single_only" value="on" />}
              <button className="btn" type="submit" disabled={!hasSingleOnly} aria-label={singleOnly ? "Allow use together with other workspaces" : `Restrict to ${tenantName} on its own`}>{singleOnly ? "Allow" : "Restrict"}</button>
            </form>
          </SettingRow>
          <SettingRow title="Used today" value={<>{usage.items} of {usage.itemLimit} items · {usage.mb} of {usage.mbLimit} MB · {calls(usage.calls)}<span className="hint setting-note">Daily limits for the whole workspace, counted in UTC.</span></>} />
        </div>
      </section>
      <section className="card stack" aria-labelledby="ai-everyone">
        <h2 id="ai-everyone">Other people&rsquo;s connections</h2>
        <p className="muted">Who connected which assistant. You see no content here.</p>
        {others.length === 0 ? <p className="muted">Nobody else has an active connection.</p> : <ConnectionRows rows={others} own={false} />}
      </section>
    </>
  );
}
