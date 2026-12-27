import type { ReactNode } from "react";
import Link from "next/link";

export type SettingsTab = { id: string; label: string };
export type SettingsTone = "ok" | "warn" | "off";

/** The section a `?tab=` value names; anything unknown (or missing) is the first one. */
export function parseTab<T extends SettingsTab>(tabs: readonly T[], value: string | string[] | undefined): T["id"] {
  const v = Array.isArray(value) ? value[0] : value;
  return tabs.find((t) => t.id === v)?.id ?? tabs[0]!.id;
}

/** The address of a section; the first one is the page itself. */
export const tabHref = (base: string, tabs: readonly SettingsTab[], id: string) => (id === tabs[0]?.id ? base : `${base}?tab=${id}`);

/**
 * The top of a settings page (issue #833): the name, its state in a word, a short fact or two, an optional button, and the sections with one address each.
 * The same bar as GitHub, Jira, Workspace settings and Account.
 */
export function SettingsHeader({ title, state, tone = "off", facts = [], action, base, tabs = [], current }: {
  title: string; state?: string; tone?: SettingsTone; facts?: ReactNode[]; action?: ReactNode; base: string; tabs?: readonly SettingsTab[]; current?: string;
}) {
  return (
    <>
      <section className="status-header" aria-label={`${title} status`}>
        <h1>{title}</h1>
        {state && <span className={`status-pill status-${tone}`}>{state}</span>}
        {facts.map((f, n) => <span className="muted" key={n}>{f}</span>)}
        {action && <div className="status-next">{action}</div>}
      </section>
      {tabs.length > 1 && (
        <nav aria-label={`${title} sections`} className="sub-tabs">
          {tabs.map((t) => (
            <Link key={t.id} href={tabHref(base, tabs, t.id)} className={current === t.id ? "sub-tab sub-tab-active" : "sub-tab"} aria-current={current === t.id ? "page" : undefined}>{t.label}</Link>
          ))}
        </nav>
      )}
    </>
  );
}
