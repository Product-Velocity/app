"use client";

import { useId, useState, type ReactNode } from "react";

/** One setting: what it is, how it stands, one button. The form behind the button opens under the row. */
export function SettingRow({ title, value, action, children, startOpen = false }: { title: string; value: ReactNode; /** the button's word, for example "Change" */ action?: string; children?: ReactNode; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return (
    <div className="setting-row">
      <div className="setting-line">
        <strong className="setting-name">{title}</strong>
        <div className="setting-value">{value}</div>
        {action && children && (
          <button type="button" className="btn" aria-expanded={open} aria-controls={id} aria-label={open ? `Close ${title}` : `${action}: ${title}`} onClick={() => setOpen((o) => !o)}>{open ? "Close" : action}</button>
        )}
        {!action && children}
      </div>
      {action && children && <div id={id} className="setting-panel" hidden={!open}>{children}</div>}
    </div>
  );
}
