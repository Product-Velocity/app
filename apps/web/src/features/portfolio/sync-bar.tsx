"use client";

import { useEffect, useRef, useState } from "react";
import { RankLoader } from "../../components/rank-loader";

/** True once `busy` has lasted 300 ms, and then for at least 400 ms: the brand book's timing for the loader, so it never just flickers. */
function useHeld(busy: boolean): boolean {
  const [shown, setShown] = useState(false);
  const since = useRef(0);
  useEffect(() => {
    if (busy === shown) return;
    const wait = busy ? 300 : Math.max(0, 400 - (Date.now() - since.current));
    const timer = setTimeout(() => { if (busy) since.current = Date.now(); setShown(busy); }, wait);
    return () => clearTimeout(timer);
  }, [busy, shown]);
  return shown;
}

/**
 * The progress of the Sync window: the Rank loader, the words (how far, and what is being worked on now) and a bar that shows only a real count.
 * It stays mounted, so the loader can keep its minimum time after the work has ended.
 */
export function SyncBar({ busy, label, done, total, now }: { busy: boolean; label: string; done: number; total: number; now?: string }) {
  const loader = useHeld(busy);
  if (!busy && !loader) return null;
  const at = Math.min(done, total);
  return (
    <div className="sync-bar">
      {loader && <RankLoader />}
      <div className="sync-bar-body">
        <p role="status" aria-live="polite" className="sync-bar-text"><strong>{label}</strong>{now ? <span className="muted"> · {now}</span> : null}</p>
        <div className="sync-bar-track" role="progressbar" aria-label="Sync progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={at}>
          <div className="sync-bar-fill" style={{ width: `${total ? (at / total) * 100 : 0}%` }} />
        </div>
      </div>
    </div>
  );
}
