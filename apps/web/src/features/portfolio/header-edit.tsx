"use client";

import { useId, useState } from "react";
import { resolveGroup } from "@pv/domain";
import type { FieldCtx } from "./item-fields";
import type { GridItem } from "./types";

/** The name and the group in the panel's top bar, edited where they are read (issue #794). Same edit path as the fields: undo, audit and locks apply. */
function useInline(ctx: FieldCtx, row: GridItem, key: "initiative_name" | "initiative_group") {
  const stored = row[key] == null ? "" : String(row[key]);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = (text: string) => {
    setDraft(null);
    if (text.trim() === stored) { setError(null); return; }
    const r = ctx.controller.edit(row.id, key, text);
    setError(r.ok ? null : r.error);
  };
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
    else if (e.key === "Escape") { setDraft(null); setError(null); e.stopPropagation(); e.currentTarget.blur(); }
  };
  return { stored, draft, setDraft, error, commit, keys };
}

export function HeaderName({ ctx, row, titleId }: { ctx: FieldCtx; row: GridItem; titleId: string }) {
  const { stored, draft, setDraft, error, commit, keys } = useInline(ctx, row, "initiative_name");
  if (!ctx.controller.canEdit) return <h2 id={titleId} className="ip-title">{stored}</h2>;
  return (
    <>
      <h2 id={titleId} className="ip-title ip-title-edit">
        <input
          type="text" className="ip-inline ip-inline-name" aria-label="Initiative Name" value={draft ?? stored} title="Click to rename"
          onFocus={() => setDraft(stored)} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => { if (draft !== null) commit(e.target.value); }} onKeyDown={keys}
        />
      </h2>
      {error && <p role="alert" className="pf-error">{error}</p>}
    </>
  );
}

export function HeaderGroup({ ctx, row, project }: { ctx: FieldCtx; row: GridItem; project: string }) {
  const id = useId();
  const { stored, draft, setDraft, error, commit, keys } = useInline(ctx, row, "initiative_group");
  const canEdit = ctx.controller.canEdit;
  const names = canEdit ? ctx.controller.groupNames() : [];
  const r = draft !== null ? resolveGroup(draft, names) : null;
  const rank = <span className="muted ip-rank">#{row.stack_rank} globally · #{row.project_rank} in {project || "its project"}</span>;
  return (
    <>
      <div className="ip-subline">
        {canEdit ? (
          <>
            <input
              type="text" list={`${id}-list`} className="ip-inline ip-inline-group" aria-label="Initiative Group" autoComplete="off"
              placeholder="+ Add group" title={stored || "Add the initiative group"} value={draft ?? stored}
              size={Math.min(40, Math.max(10, (draft ?? stored).length + 2))}
              onFocus={() => setDraft(stored)} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => { if (draft !== null) commit(e.target.value); }} onKeyDown={keys}
            />
            <datalist id={`${id}-list`}>{names.map((g) => <option key={g} value={g} />)}</datalist>
          </>
        ) : stored ? <span className="ip-group-text" title={stored}>{stored}</span> : null}
        {rank}
      </div>
      {r?.kind === "new" && (
        <p role="status" className="pf-hint">“{r.name}” is a new group and will be created.{r.similar.length > 0 && ` Looks like ${r.similar.map((s) => `“${s}”`).join(", ")}: type it exactly to reuse it.`}</p>
      )}
      {error && <p role="alert" className="pf-error">{error}</p>}
    </>
  );
}
