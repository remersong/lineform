// A timer that keeps its pace in a background tab. Browsers slow page timers to once a minute there, but not a worker's, and
// this page is in the background exactly when it matters: while someone chats with the AI that's waiting for a build.
import { useEffect, useRef } from "react";

/** Calls `fn` every `ms`. `background`: also while the tab is hidden. */
export function useTicker(fn: () => void, ms: number, background: boolean) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.onmessage = () => (background || document.visibilityState === "visible") && latest.current();
    const back = () => document.visibilityState === "visible" && latest.current();
    document.addEventListener("visibilitychange", back);
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
      document.removeEventListener("visibilitychange", back);
    };
  }, [ms, background]);
}
