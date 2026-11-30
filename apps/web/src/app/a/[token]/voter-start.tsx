import type { ReactNode } from "react";
import { CONSENT_GROUP_RESULT_LINE, CONSENT_LINES, voterStartCopy, type Method } from "@/lib/alignment";

/**
 * Shared start-voting screen content across all four voting methods (#756):
 * context pills, warm second-person invitation, a quick-read "How your vote works" card, optional consent notice, CTA slot, and reassurance line.
 */
export function VoterStartPanel({
  method,
  itemCount,
  coinsTotal,
  coinsMax,
  consentRequired,
  showGroupResult = false,
  retentionMonths,
  cta,
}: {
  method: Method;
  itemCount: number;
  coinsTotal: number;
  coinsMax: number;
  consentRequired: boolean;
  showGroupResult?: boolean;
  retentionMonths: number;
  cta: ReactNode;
}) {
  const copy = voterStartCopy(method, { itemCount, coinsTotal, coinsMax });
  return (
    <>
      <div className="voter-pills">
        {copy.pills.map((p) => (
          <span key={p} className="voter-pill">{p}</span>
        ))}
      </div>
      <p>{copy.intro}</p>
      <div className="voter-how-card">
        <p className="voter-how-title">{copy.howTitle}</p>
        <p className="voter-how-intro">{copy.howIntro}</p>
        <ul className="voter-how-list">
          {copy.bullets.map((b) => (
            <li key={b.term}>
              <span><strong>{b.term}:</strong> {b.text}</span>
            </li>
          ))}
        </ul>
      </div>
      {consentRequired && (
        <>
          <div className="notice">
            <p><strong>Before you start</strong></p>
            <ul>
              {CONSENT_LINES.map((l) => <li key={l}>{l}</li>)}
              {showGroupResult && <li>{CONSENT_GROUP_RESULT_LINE}</li>}
              <li>Your personal data is kept for {retentionMonths} months after the session closes.</li>
            </ul>
          </div>
          <p className="muted">By continuing you agree to this. To have your data removed, ask the person who invited you.</p>
        </>
      )}
      {cta}
      <p className="voter-reassurance">{copy.reassurance}</p>
    </>
  );
}
