// A bottom sheet like iOS's: drag it between stops ("detents"), flick it down to close, the background dims with it.
// Dragging works from anywhere on the sheet while its content is scrolled to the top.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SETTLE, SNAPPY, spring, velocityTracker, type Stop } from "./spring";

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Heights it rests at, as fractions of the screen (default: one stop that fits up to 90%). */
  detents?: number[];
  /** Accessible name. */
  label?: string;
};

export function Sheet(props: SheetProps) {
  if (!props.open || typeof document === "undefined") return null;
  return createPortal(<OpenSheet {...props} />, document.body);
}

function OpenSheet({ onClose, children, detents = [0.9], label }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const y = useRef(0); // how far down the sheet is pushed from its tallest stop, in px
  const anim = useRef<Stop | null>(null);
  const stops = [...detents].sort((a, b) => a - b);
  const tallest = stops[stops.length - 1]!;

  const height = () => window.innerHeight * tallest;
  const offsets = () => stops.map((s) => (tallest - s) * window.innerHeight); // y for each stop; smallest y = tallest stop
  const apply = (v: number) => {
    y.current = v;
    if (panel.current) panel.current.style.transform = `translate3d(0,${v}px,0)`;
    if (backdrop.current) backdrop.current.style.opacity = String(Math.max(0, 1 - v / height()) * 0.4);
  };
  const close = (velocity = 0) => {
    anim.current?.();
    anim.current = spring(y.current, height(), apply, { velocity, config: SNAPPY, onDone: onClose });
  };

  // Open: slide up to the first stop; keep the page underneath from scrolling.
  useLayoutEffect(() => {
    apply(height());
    anim.current = spring(height(), offsets()[0]!, apply, { config: SETTLE });
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      removeEventListener("keydown", onKey);
      anim.current?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => panel.current?.focus(), []);

  const drag = useRef<{ id: number; startY: number; startOffset: number; tracker: ReturnType<typeof velocityTracker>; active: boolean } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { id: e.pointerId, startY: e.clientY, startOffset: y.current, tracker: velocityTracker(), active: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.startY;
    if (!d.active) {
      // Take over once it's clearly a vertical drag that the content can't scroll itself.
      const atTop = (content.current?.scrollTop ?? 0) <= 0;
      if (Math.abs(dy) < 6 || (!atTop && dy > 0) || (dy < 0 && y.current <= 0)) return;
      d.active = true;
      anim.current?.();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    d.tracker.add(e.clientY);
    // Above the tallest stop it resists, like iOS.
    const raw = d.startOffset + dy;
    apply(raw < 0 ? raw / 3 : raw);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active || d.id !== e.pointerId) return;
    const speed = d.tracker.speed(); // px/s, + is down
    const projected = y.current + speed * 0.2;
    const all = offsets();
    if (projected > all[0]! + (height() - all[0]!) / 2 || (speed > 900 && y.current >= all[0]! - 1)) return close(speed);
    const target = all.reduce((a, b) => (Math.abs(b - projected) < Math.abs(a - projected) ? b : a));
    anim.current = spring(y.current, target, apply, { velocity: speed, config: SETTLE });
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1000 }}>
      <div ref={backdrop} onClick={() => close()} style={{ position: "absolute", inset: 0, background: "#000", opacity: 0 }} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: `${tallest * 100}vh`,
          display: "flex",
          flexDirection: "column",
          borderRadius: "14px 14px 0 0",
          background: "var(--lineform-sheet, Canvas)",
          boxShadow: "0 -8px 40px rgba(0,0,0,0.18)",
          outline: "none",
          willChange: "transform",
          transform: "translate3d(0,100vh,0)",
        }}
      >
        <div aria-hidden style={{ padding: "8px 0 6px", flexShrink: 0 }}>
          <div style={{ width: 36, height: 5, margin: "0 auto", borderRadius: 3, background: "color-mix(in srgb, currentColor 25%, transparent)" }} />
        </div>
        <div ref={content} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", paddingBottom: "env(safe-area-inset-bottom)" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
