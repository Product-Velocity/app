"use client";

import { useActionState, useState } from "react";
import { PROFILE_SECTIONS } from "@pv/domain";
import { DocText } from "@/components/doc-text";
import { saveProfile, setProfileStatus, type ProfileState } from "./actions";

type Sections = Record<string, string>;
type Part = (typeof PROFILE_SECTIONS)[number];

/** The profile as text; an admin edits one part at a time (issue #833). */
export function ProfileParts({ sections, version, canEdit }: { sections: Sections; version: number | null; canEdit: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  return (
    <div className="profile-parts">
      {PROFILE_SECTIONS.map((s) => {
        const text = (sections[s.key] ?? "").trim();
        const editing = open === s.key;
        return (
          <section key={s.key} className="profile-part" aria-labelledby={`cp-t-${s.key}`}>
            <div className="profile-head">
              <h3 id={`cp-t-${s.key}`}>{s.title}</h3>
              {saved === s.key && !editing && <span role="status" className="hint">Saved</span>}
              {canEdit && !editing && (
                <button type="button" className="btn" disabled={open !== null} title={open !== null ? "Save or cancel the part you are editing first" : undefined} aria-label={`${text ? "Edit" : "Add"} ${s.title}`} onClick={() => { setSaved(null); setOpen(s.key); }}>{text ? "Edit" : "Add"}</button>
              )}
            </div>
            {editing
              ? <PartEditor part={s} sections={sections} version={version} onDone={(ok) => { setOpen(null); if (ok) setSaved(s.key); }} />
              : text ? <div className="profile-text"><DocText text={text} /></div> : <p className="hint">Not filled in. {s.covers}</p>}
          </section>
        );
      })}
    </div>
  );
}

function PartEditor({ part, sections, version, onDone }: { part: Part; sections: Sections; version: number | null; onDone: (saved: boolean) => void }) {
  // the other parts and the version are kept as they were when the editor opened: if anyone changed the profile since, the save is refused instead of undoing their work
  const [base] = useState({ sections, version });
  const [text, setText] = useState(sections[part.key] ?? "");
  const [state, save, saving] = useActionState<ProfileState, FormData>(async (prev, form) => {
    const r = await saveProfile(prev, form);
    if (r?.saved) onDone(true);
    return r;
  }, null);
  return (
    <form action={save} className="stack">
      <input type="hidden" name="version" value={base.version ?? ""} />
      {PROFILE_SECTIONS.filter((s) => s.key !== part.key).map((s) => <input key={s.key} type="hidden" name={s.key} value={base.sections[s.key] ?? ""} />)}
      <textarea autoFocus name={part.key} rows={8} value={text} onChange={(e) => setText(e.target.value)} maxLength={8000} aria-labelledby={`cp-t-${part.key}`} aria-describedby={`cp-${part.key}-help`} />
      <p id={`cp-${part.key}-help`} className="hint">{part.covers}</p>
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      <div className="setting-buttons">
        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        <button className="btn" type="button" disabled={saving} onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** Confirm or reopen, next to the state of the profile. */
export function ProfileStatusForm({ status }: { status: "draft" | "confirmed" }) {
  const [state, act, busy] = useActionState<ProfileState, FormData>(setProfileStatus, null);
  const confirmed = status === "confirmed";
  return (
    <form action={act} className="stack">
      <input type="hidden" name="status" value={confirmed ? "draft" : "confirmed"} />
      <div><button className={confirmed ? "btn" : "btn btn-primary"} type="submit" disabled={busy}>{confirmed ? "Reopen as draft" : "Confirm this profile"}</button></div>
      {!confirmed && <p className="hint">Confirming says the text below is right and safe for Claude to use. Claude cannot do it.</p>}
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      {state?.saved && <p role="status" className="notice">{state.saved}</p>}
    </form>
  );
}
