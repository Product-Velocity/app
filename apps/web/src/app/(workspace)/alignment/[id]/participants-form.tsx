"use client";

import { useActionState, useId } from "react";
import type { Group } from "@/lib/alignment";
import { addParticipants, type PeopleState } from "../actions";

export type AddParticipantsAction = (prev: PeopleState, form: FormData) => Promise<PeopleState>;

/** Paste a list from a spreadsheet (email, name, group) or a CSV. */
export function ParticipantsForm({
  sessionId,
  groups,
  addAction = addParticipants,
}: {
  sessionId: string;
  groups: Group[];
  addAction?: AddParticipantsAction;
}) {
  const uid = useId();
  const [state, action, pending] = useActionState<PeopleState, FormData>(addAction, null);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="id" value={sessionId} />
      <div className="field">
        <label htmlFor={`${uid}-people`}>Paste people, one per line: email, name, group</label>
        <textarea
          id={`${uid}-people`}
          name="people"
          rows={4}
          placeholder={"ann@example.com, Ann, Engineering\nbob@example.com"}
          spellCheck={false}
          required
        />
        <p className="hint">
          Copy rows from a spreadsheet or CSV and paste them here. Name and group are optional; repeated addresses merge into the person already listed.
        </p>
      </div>
      <div className="row-form">
        <div className="field">
          <label htmlFor={`${uid}-group`}>Group for people without one</label>
          <select id={`${uid}-group`} name="default_group" defaultValue={groups[0]?.id}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>
        <div>
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add people"}
          </button>
        </div>
      </div>
      {state?.ok && <p role="status" className="notice">{state.ok}</p>}
      {state?.error && <p role="alert" className="error">{state.error}</p>}
      {state?.problems && state.problems.length > 0 && (
        <ul className="muted">
          {state.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
