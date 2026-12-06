"use client";

import { useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";

/**
 * The building blocks every tab of the item panel shares (issue #794): a block on top with the status and the frequent edits, a row of tiles,
 * and sections that start open and close when their title is clicked. A section is a native <details>, so the keyboard (Enter, Space) and
 * screen readers work with nothing added, and what a person closed stays closed while the item is open.
 */

/** A collapsible section: title, one line that says what is inside, and an optional filled count with a small bar. Open unless `defaultOpen` is false. */
export function PanelSection({ title, summary, filled, of, locked, defaultOpen = true, children }: {
  title: string; summary?: ReactNode;
  /** With `of`: "4/25" and a bar. */
  filled?: number; of?: number;
  /** Read-only section (set by the tracker or calculated). */
  locked?: boolean;
  defaultOpen?: boolean; children: ReactNode;
}) {
  const showCount = filled !== undefined && of !== undefined && of > 0;
  return (
    <details className="ip-section" open={defaultOpen}>
      <summary>
        <h3 className="ip-sec-title">{title}</h3>
        {locked && <span className="ip-sec-lock" title="Read only: set by the tracker or calculated">Locked</span>}
        <span className="ip-sec-sum muted">{summary}</span>
        {showCount && (
          <>
            <span className="ip-sec-count mono" aria-label={`${filled} of ${of} filled`}>{filled}/{of}</span>
            <span className="ip-sec-bar" aria-hidden="true"><span style={{ width: `${Math.round((100 * filled) / of)}%` }} /></span>
          </>
        )}
      </summary>
      <div className="ip-sec-body">{children}</div>
    </details>
  );
}

/** The block at the top of a tab: a numbered heading, an optional note beside it and the content. */
export function PanelBlock({ n, title, note, tone = "plain", className, children }: { n?: number; title: string; note?: ReactNode; tone?: "plain" | "tint"; className?: string; children?: ReactNode }) {
  return (
    <section className={`ip-block ip-block-${tone}${className ? ` ${className}` : ""}`} aria-label={title}>
      <div className="ip-block-head">
        {n !== undefined && <span className="ip-badge" aria-hidden="true">{n}</span>}
        <h3>{title}</h3>
        {note && <span className="muted ip-block-note">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** A row of small facts: a label over a value. */
export function Tiles({ items, label }: { items: { label: string; value: ReactNode }[]; label: string }) {
  return (
    <dl className="ip-tiles" aria-label={label}>
      {items.map((t) => <div key={t.label} className="ip-tile"><dt>{t.label}</dt><dd className="mono">{t.value}</dd></div>)}
    </dl>
  );
}

const PREF_EVENT = "pv-pref";
const subscribePref = (cb: () => void) => { window.addEventListener("storage", cb); window.addEventListener(PREF_EVENT, cb); return () => { window.removeEventListener("storage", cb); window.removeEventListener(PREF_EVENT, cb); }; };
const noPref = () => null;

/** A setting kept in this browser (it follows the person on this device, not the account): the Hide empty switch and the pinned fields. The server render and the first client render use the default. */
export function useLocalPref<T>(key: string, initial: T): [T, (v: T) => void] {
  const read = useCallback(() => { try { return window.localStorage.getItem(key); } catch { return null; } }, [key]);
  const raw = useSyncExternalStore(subscribePref, read, noPref);
  const value = useMemo<T>(() => { if (raw === null) return initial; try { return JSON.parse(raw) as T; } catch { return initial; } }, [raw, initial]);
  const set = useCallback((v: T) => {
    try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked: not saved */ }
    window.dispatchEvent(new Event(PREF_EVENT));
  }, [key]);
  return [value, set];
}
