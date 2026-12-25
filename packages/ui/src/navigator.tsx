// A navigation stack like UINavigationController: screens slide in from the right, the one below shifts and dims, and
// you can drag back from the left edge (interactive: the screen follows your finger, and the release speed decides).
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { spring, velocityTracker, type Stop } from "./spring";

type Entry = { key: number; element: ReactNode; title?: string };
type Nav = {
  /** Shows a new screen on top. */
  push: (screen: ReactNode, options?: { title?: string }) => void;
  /** Goes back one screen (animated). */
  pop: () => void;
  canGoBack: boolean;
};

const NavContext = createContext<Nav | null>(null);

export function useNavigator(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error("useNavigator() must be used inside <Navigator>");
  return nav;
}

const EDGE = 28; // px from the left edge where a drag starts going back
const SHIFT = 0.3; // how far the screen below moves left

/**
 * The root screen is `children`. Fill the screen with it (e.g. `<div style={{ height: "100dvh" }}>`).
 * Each screen gets a bar with its title and a back button; pass `bar={false}` to draw your own.
 */
export function Navigator({ children, title, bar = true }: { children: ReactNode; title?: string; bar?: boolean }) {
  const [stack, setStack] = useState<Entry[]>([{ key: 0, element: children, title }]);
  const layers = useRef(new Map<number, HTMLDivElement>());
  const shades = useRef(new Map<number, HTMLDivElement>());
  const anim = useRef<Stop | null>(null);
  const nextKey = useRef(1);
  const busy = useRef(false);
  const entering = useRef<number | null>(null);

  // The root screen re-renders with its parent.
  const entries = stack.map((e, i) => (i === 0 ? { ...e, element: children, title } : e));

  /** progress: 0 = top screen in place, 1 = top screen fully off to the right. */
  const place = useCallback((top: number, below: number | undefined, progress: number) => {
    const width = window.innerWidth;
    const t = layers.current.get(top);
    if (t) t.style.transform = `translate3d(${progress * width}px,0,0)`;
    if (below !== undefined) {
      const b = layers.current.get(below);
      if (b) b.style.transform = `translate3d(${-(1 - progress) * SHIFT * width}px,0,0)`;
      const shade = shades.current.get(below);
      if (shade) shade.style.opacity = String((1 - progress) * 0.12);
    }
  }, []);

  const push = useCallback((element: ReactNode, options?: { title?: string }) => {
    if (busy.current) return;
    const key = nextKey.current++;
    entering.current = key;
    setStack((s) => [...s, { key, element, title: options?.title }]);
  }, []);

  // Slide a newly pushed screen in (after it mounts).
  useLayoutEffect(() => {
    const key = entering.current;
    if (key === null) return;
    entering.current = null;
    const below = stack[stack.length - 2]?.key;
    busy.current = true;
    place(key, below, 1);
    anim.current = spring(1, 0, (p) => place(key, below, p), { onDone: () => (busy.current = false) });
  }, [stack, place]);

  const finishPop = useCallback(
    (from: number, velocity = 0) => {
      const top = stack[stack.length - 1]!.key;
      const below = stack[stack.length - 2]?.key;
      busy.current = true;
      anim.current?.();
      anim.current = spring(from, 1, (p) => place(top, below, p), {
        velocity,
        onDone: () => {
          busy.current = false;
          setStack((s) => s.slice(0, -1));
        },
      });
    },
    [stack, place],
  );

  const pop = useCallback(() => {
    if (stack.length > 1 && !busy.current) finishPop(0);
  }, [stack.length, finishPop]);

  // Edge swipe back, on the top screen.
  const drag = useRef<{ id: number; x0: number; tracker: ReturnType<typeof velocityTracker>; progress: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (stack.length < 2 || e.clientX > EDGE || busy.current) return;
    anim.current?.();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x0: e.clientX, tracker: velocityTracker(), progress: 0 };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.progress = Math.max(0, Math.min(1, (e.clientX - d.x0) / window.innerWidth));
    d.tracker.add(e.clientX);
    place(stack[stack.length - 1]!.key, stack[stack.length - 2]?.key, d.progress);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const speed = d.tracker.speed() / window.innerWidth; // screen widths per second
    const top = stack[stack.length - 1]!.key;
    const below = stack[stack.length - 2]?.key;
    if (d.progress > 0.4 || speed > 0.6) finishPop(d.progress, Math.max(0, speed));
    else anim.current = spring(d.progress, 0, (p) => place(top, below, p), { velocity: Math.min(0, speed) });
  };

  const nav = useMemo<Nav>(() => ({ push, pop, canGoBack: stack.length > 1 }), [push, pop, stack.length]);

  return (
    <NavContext.Provider value={nav}>
      <div style={{ position: "relative", height: "100%", overflow: "hidden", isolation: "isolate" }}>
        {entries.map((entry, i) => {
          const isTop = i === entries.length - 1;
          return (
            <div
              key={entry.key}
              ref={(el) => {
                if (el) layers.current.set(entry.key, el);
                else layers.current.delete(entry.key);
              }}
              // Only the top two screens are visible; deeper ones stay mounted (keeping their state) but hidden.
              aria-hidden={!isTop}
              inert={!isTop}
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                flexDirection: "column",
                background: "var(--euclid-screen, Canvas)",
                visibility: i >= entries.length - 2 ? "visible" : "hidden",
                boxShadow: i > 0 ? "-8px 0 24px rgba(0,0,0,0.12)" : undefined,
                willChange: "transform",
                touchAction: "pan-y",
              }}
              onPointerDown={isTop ? onPointerDown : undefined}
              onPointerMove={isTop ? onPointerMove : undefined}
              onPointerUp={isTop ? onPointerUp : undefined}
              onPointerCancel={isTop ? onPointerUp : undefined}
            >
              {bar && <Bar title={entry.title} back={i > 0 ? (entries[i - 1]!.title ?? "Back") : undefined} onBack={pop} />}
              <div style={{ flex: 1, minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch" }}>{entry.element}</div>
              <div
                ref={(el) => {
                  if (el) shades.current.set(entry.key, el);
                  else shades.current.delete(entry.key);
                }}
                style={{ position: "absolute", inset: 0, background: "#000", opacity: 0, pointerEvents: "none" }}
              />
            </div>
          );
        })}
      </div>
    </NavContext.Provider>
  );
}

function Bar({ title, back, onBack }: { title?: string; back?: string; onBack: () => void }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "1fr auto 1fr",
        alignItems: "center",
        minHeight: 44,
        padding: "env(safe-area-inset-top) 8px 0",
        boxSizing: "content-box",
        font: "600 17px/1.2 system-ui, -apple-system, sans-serif",
        borderBottom: "0.5px solid color-mix(in srgb, currentColor 15%, transparent)",
        flexShrink: 0,
      }}
    >
      <div>
        {back && (
          <button
            onClick={onBack}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 2,
              maxWidth: "100%",
              padding: "10px 6px",
              border: 0,
              background: "none",
              color: "var(--euclid-accent, #007aff)",
              font: "400 17px/1 system-ui, -apple-system, sans-serif",
              cursor: "pointer",
            }}
          >
            <svg width="12" height="20" viewBox="0 0 12 20" aria-hidden>
              <path d="M10 2 2 10l8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{back}</span>
          </button>
        )}
      </div>
      <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textAlign: "center", maxWidth: "60vw" }}>{title}</div>
      <div />
    </div>
  );
}
