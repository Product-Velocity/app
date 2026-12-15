"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { perfEntries, perfLinkClicked, perfNavCommitted, perfSubscribe, slowestStep, type PerfEntry } from "@/lib/perf";

const FLAG = "pvPerf";

/**
 * Starts the clock when a link to another page of the app is clicked and stops it when the address changes (the server render and its
 * transfer). The data load is timed by the screens themselves (useWorkspaceController). Open any page with ?perf=1 to show the small
 * readout of the last loads on this screen, ?perf=0 to hide it; the choice is kept in this browser only.
 */
export function PerfTracker() {
  const pathname = usePathname();
  useEffect(() => { perfNavCommitted(); }, [pathname]);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin || a.pathname === window.location.pathname) return;
      perfLinkClicked();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("perf");
      if (q === "1") window.localStorage.setItem(FLAG, "1");
      else if (q === "0") window.localStorage.removeItem(FLAG);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the flag lives only in this browser
      setShown(window.localStorage.getItem(FLAG) === "1");
    } catch { /* storage may be unavailable */ }
  }, [pathname]);
  return shown ? <PerfReadout /> : null;
}

const EMPTY: readonly PerfEntry[] = [];
function PerfReadout() {
  const list = useSyncExternalStore(perfSubscribe, () => perfEntries(), () => EMPTY);
  const last = list.slice(-6).reverse();
  return (
    <aside aria-label="Load times" data-testid="perf-readout" style={{ position: "fixed", left: 8, bottom: 8, zIndex: 50, background: "#fff", border: "1px solid #c8ccd2", borderRadius: 6, padding: "6px 8px", fontFamily: "var(--font-mono, monospace)", fontSize: 11, maxWidth: 360, boxShadow: "0 2px 8px rgba(0,0,0,.12)" }}>
      <strong>Load times (ms)</strong> <span className="muted">screen · total · page · data · slowest request</span>
      {last.length === 0 && <div className="muted">Open another screen to see its times.</div>}
      {last.map((e, i) => {
        const s = slowestStep(e);
        return <div key={i}>{e.screen} · {e.totalMs} · {e.navMs ?? "–"} · {e.dataMs} · {s ? `${s[0]} ${s[1]}` : "–"}</div>;
      })}
    </aside>
  );
}
