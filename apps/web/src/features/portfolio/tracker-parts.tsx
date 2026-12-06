"use client";

import type { ReactNode } from "react";

/**
 * The ownership line of a tracker tab, the same for GitHub and Jira (tracker parity): who owns what the initiative is, what that means, and the
 * button that changes it, with Undo straight after a change. The button words stay "Take ownership" and "Make read only".
 */
export function OwnerRow({ tracker, mode, canEdit, busy, explanation, onChange, undoMode, onUndo }: {
  tracker: "GitHub" | "Jira"; mode: "push" | "follow"; canEdit: boolean; busy: boolean; explanation: ReactNode;
  onChange: (mode: "push" | "follow") => void; undoMode: "push" | "follow" | null; onUndo: (mode: "push" | "follow") => void;
}) {
  return (
    <div className="ip-owner">
      <p className="ip-owner-line">
        <strong>Ownership:</strong>{" "}
        <span className={mode === "push" ? "pill tone-ok" : "pill"}>{mode === "push" ? "Product Velocity owns it" : `Read only, follows ${tracker}`}</span>
        {canEdit && (
          <>
            {" "}
            <button type="button" className="btn" disabled={busy} onClick={() => onChange(mode === "push" ? "follow" : "push")}>{mode === "push" ? "Make read only" : "Take ownership"}</button>
          </>
        )}
        {undoMode && <> <button type="button" className="btn" disabled={busy} onClick={() => onUndo(undoMode)}>Undo</button></>}
      </p>
      <p className="muted ip-owner-text">{explanation}</p>
    </div>
  );
}
