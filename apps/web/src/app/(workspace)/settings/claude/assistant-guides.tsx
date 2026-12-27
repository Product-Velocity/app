"use client";

import { useState } from "react";
import type { SetupGuide } from "@pv/domain";

const SHORT: Record<string, string> = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini" };

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="btn" type="button" aria-label={copied ? `${label} copied` : `Copy ${label}`} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
    }}>{copied ? "Copied" : "Copy"}</button>
  );
}

/** The connector address and the steps of one assistant at a time (issue #833). */
export function AssistantGuides({ url, guides }: { url: string; guides: SetupGuide[] }) {
  const [picked, setPicked] = useState(guides[0]!.assistant);
  const g = guides.find((x) => x.assistant === picked) ?? guides[0]!;
  return (
    <>
      <div className="filter-chips" role="group" aria-label="Which assistant do you use?">
        {guides.map((x) => (
          <button key={x.assistant} type="button" className={x.assistant === picked ? "chip chip-on" : "chip"} aria-pressed={x.assistant === picked} onClick={() => setPicked(x.assistant)}>{SHORT[x.assistant] ?? x.title}</button>
        ))}
      </div>
      <div className="row-form">
        <label className="field copy-field">
          <span>Connector URL</span>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <CopyButton text={url} label="connector URL" />
      </div>
      <div className="stack" role="region" aria-label={`Steps for ${g.title}`} key={g.assistant}>
        <h3>{g.title}</h3>
        <ol className="guide-steps">{g.steps.map((t) => <li key={t}>{t}</li>)}</ol>
        {g.snippet && (
          <div>
            <div className="code-head"><span className="hint">{g.snippet.label}</span><CopyButton text={g.snippet.code} label={`${g.snippet.label} command`} /></div>
            <pre className="code-block" tabIndex={0} aria-label={`${g.snippet.label} command`}>{g.snippet.code}</pre>
          </div>
        )}
        {g.note && <p className="muted">{g.note}</p>}
      </div>
    </>
  );
}
