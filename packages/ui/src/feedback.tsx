// Pull to refresh and toasts.
import { lineform } from "@lineform/sdk";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { spring, type Stop } from "./spring";

const THRESHOLD = 70; // px pulled before letting go refreshes

/**
 * Wrap scrolling content: drag down at the top to call onRefresh (wait on its promise). Like UIRefreshControl, a
 * tick when it arms and a spinner while it runs. Works in the page or inside any scrolling container.
 */
export function PullToRefresh({ onRefresh, children }: { onRefresh: () => Promise<unknown>; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const anim = useRef<Stop | null>(null);
  const latest = useRef({ refreshing, onRefresh });
  latest.current = { refreshing, onRefresh };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let start: { y: number; armed: boolean } | null = null;
    let distance = 0;
    const scrollTop = () => {
      // The nearest scrolling ancestor, or the page.
      for (let p: HTMLElement | null = el.parentElement; p; p = p.parentElement) {
        if (p.scrollHeight > p.clientHeight && /(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p.scrollTop;
      }
      return window.scrollY;
    };
    const onStart = (e: TouchEvent) => {
      start = !latest.current.refreshing && scrollTop() <= 0 ? { y: e.touches[0]!.clientY, armed: false } : null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dy = e.touches[0]!.clientY - start.y;
      if (dy <= 0) return setPull(0);
      if (e.cancelable) e.preventDefault(); // we own this drag now (no page bounce)
      distance = Math.min(140, dy * 0.5);
      setPull(distance);
      if (!start.armed && distance >= THRESHOLD) {
        start.armed = true;
        lineform.haptics.impact("light");
      }
    };
    const onEnd = async () => {
      if (!start) return;
      const armed = start.armed;
      start = null;
      anim.current?.();
      if (!armed) {
        anim.current = spring(distance, 0, setPull);
        return;
      }
      setRefreshing(true);
      anim.current = spring(distance, 56, setPull);
      try {
        await latest.current.onRefresh();
      } finally {
        setRefreshing(false);
        anim.current = spring(56, 0, setPull);
      }
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  return (
    <div ref={box} style={{ position: "relative" }}>
      <div aria-hidden={!refreshing} aria-live="polite" style={{ position: "absolute", left: 0, right: 0, top: 0, height: pull, display: "grid", placeItems: "center", overflow: "hidden" }}>
        <Spinner progress={refreshing ? 1 : Math.min(1, pull / THRESHOLD)} spinning={refreshing} />
      </div>
      <div style={{ transform: `translate3d(0,${pull}px,0)` }}>{children}</div>
    </div>
  );
}

function Spinner({ progress, spinning }: { progress: number; spinning: boolean }) {
  const spokes = 8;
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" role={spinning ? "img" : undefined} aria-label={spinning ? "Refreshing" : undefined} style={{ animation: spinning ? "lineform-spin 0.8s steps(8) infinite" : undefined }}>
      <style>{"@keyframes lineform-spin { to { transform: rotate(360deg) } }"}</style>
      {Array.from({ length: spokes }, (_, i) =>
        i / spokes < progress ? (
          <line key={i} x1="13" y1="3" x2="13" y2="8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity={0.25 + (0.75 * (i + 1)) / spokes} transform={`rotate(${(i * 360) / spokes} 13 13)`} />
        ) : null,
      )}
    </svg>
  );
}

// --- Toasts ---

type ToastOptions = { action?: { label: string; onAction: () => void }; duration?: number };
type ToastItem = ToastOptions & { id: number; text: string };
const ToastContext = createContext<((text: string, options?: ToastOptions) => void) | null>(null);

/** Put once around the app; then `const toast = useToast(); toast("Saved", { action: { label: "Undo", onAction } })`. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nextId = useRef(0);
  const show = useCallback((text: string, options: ToastOptions = {}) => {
    clearTimeout(timer.current);
    const id = ++nextId.current;
    setItem({ ...options, id, text });
    timer.current = setTimeout(() => setItem((t) => (t?.id === id ? null : t)), options.duration ?? 4000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {item &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="status"
            key={item.id}
            style={{
              position: "fixed",
              left: 16,
              right: 16,
              bottom: "calc(env(safe-area-inset-bottom) + var(--lineform-tab-bar, 0px) + 12px)",
              zIndex: 2000,
              margin: "0 auto",
              maxWidth: 440,
              display: "flex",
              alignItems: "center",
              gap: 12,
              padding: "12px 8px 12px 16px",
              borderRadius: 14,
              background: "color-mix(in srgb, #1c1c1e 92%, transparent)",
              color: "#fff",
              font: "500 15px/1.3 system-ui, -apple-system, sans-serif",
              boxShadow: "0 8px 30px rgba(0,0,0,0.25)",
              animation: "lineform-toast-in 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2)",
            }}
          >
            <style>{"@keyframes lineform-toast-in { from { transform: translateY(20px); opacity: 0 } }"}</style>
            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.text}</span>
            {item.action && (
              <button
                onClick={() => {
                  item.action!.onAction();
                  setItem(null);
                }}
                style={{ padding: "6px 10px", border: 0, borderRadius: 8, background: "none", color: "var(--lineform-toast-action, #64d2ff)", font: "600 15px/1 system-ui, -apple-system, sans-serif", cursor: "pointer" }}
              >
                {item.action.label}
              </button>
            )}
          </div>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast() needs <ToastProvider> around the app");
  return show;
}
