"use client";

import type { Choice, MergeChunk } from "@pv/domain";

export const short = (t: string) => (t.length > 600 ? `${t.slice(0, 600)}…` : t) || "(nothing: this block was removed)";

/** The blocks both sides hold differently, side by side, with the person's choice for each; then what merged on its own, so nothing is hidden. */
export function MergeChoices({ name, chunks, choices, onChoose }: { name: string; chunks: MergeChunk[]; choices: Record<number, Choice>; onChoose: (next: Record<number, Choice>) => void }) {
  const conflictIdx = chunks.flatMap((c, i) => (c.kind === "conflict" ? [i] : []));
  const auto = chunks.filter((c) => c.kind === "ours" || c.kind === "theirs" || c.kind === "both" || c.kind === "combined");
  const open = conflictIdx.filter((i) => choices[i] === undefined).length;
  return (
    <>
      {conflictIdx.map((i, n) => {
        const c = chunks[i] as Extract<MergeChunk, { kind: "conflict" }>;
        const group = `${name}-c${i}`;
        return (
          <fieldset key={i} className="push-conflict">
            <legend><strong>Both changed · block {n + 1} of {conflictIdx.length}</strong></legend>
            {c.cells && <p className="muted">A table: everything else in it merged. Your choice applies to {c.cells.join("; ")}.</p>}
            <div className="push-sides">
              <div><strong>Product Velocity</strong><pre className="push-body">{short(c.ours)}</pre></div>
              <div><strong>Confluence</strong><pre className="push-body">{short(c.theirs)}</pre></div>
            </div>
            {c.base !== "" && <details><summary>What it said before</summary><pre className="push-body">{short(c.base)}</pre></details>}
            <label><input type="radio" name={group} checked={choices[i] === "ours"} onChange={() => onChoose({ ...choices, [i]: "ours" })} /> Keep Product Velocity’s</label>{" "}
            <label><input type="radio" name={group} checked={choices[i] === "theirs"} onChange={() => onChoose({ ...choices, [i]: "theirs" })} /> Keep Confluence’s</label>{" "}
            {!c.cells && <label><input type="radio" name={group} checked={choices[i] === "both"} onChange={() => onChoose({ ...choices, [i]: "both" })} /> Keep both, one after the other</label>}
          </fieldset>
        );
      })}
      {auto.length > 0 && (
        <details>
          <summary>The {auto.length} change{auto.length === 1 ? "" : "s"} merged on {auto.length === 1 ? "its" : "their"} own</summary>
          <ul className="push-list">
            {auto.map((c, i) => (
              <li key={i}>
                <strong>{c.kind === "ours" ? "Changed in Product Velocity" : c.kind === "theirs" ? "Changed in Confluence" : c.kind === "combined" ? "Table rows and cells from both sides" : "Changed the same way on both sides"}</strong>
                <pre className="push-body">{short("text" in c ? c.text : "")}</pre>
              </li>
            ))}
          </ul>
        </details>
      )}
      {open > 0 && <p role="status" className="muted">Choose for {open === 1 ? "the block above" : `all ${open} blocks above`} to continue.</p>}
    </>
  );
}

export const unchosen = (chunks: MergeChunk[], choices: Record<number, Choice>): number => chunks.filter((c, i) => c.kind === "conflict" && choices[i] === undefined).length;
