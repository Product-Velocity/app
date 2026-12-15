/**
 * Shown the moment a link to another screen is clicked, while the server prepares it (Next.js keeps the header and shell in place).
 * Without it the old screen stays frozen until the new one is ready, which feels slower than it is.
 */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" data-testid="screen-loading">
      <div className="page-head"><span className="muted">Loading…</span></div>
      <div aria-hidden style={{ display: "grid", gap: 6, marginTop: 8 }}>
        {Array.from({ length: 10 }, (_, i) => <div key={i} style={{ height: 30, borderRadius: 4, background: "var(--grey-3, #f1f3f5)", opacity: 1 - i * 0.07 }} />)}
      </div>
    </div>
  );
}
