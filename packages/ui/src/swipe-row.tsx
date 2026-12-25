// A list row with actions behind it, like Mail: swipe left to reveal them, swipe all the way to run the first one.
import { euclid } from "@euclid/sdk";
import { useRef, type ReactNode } from "react";
import { spring, velocityTracker, type Stop } from "./spring";

export type SwipeAction = { label: ReactNode; onAction: () => void; tone?: "destructive" | "neutral" | "accent" };

const ACTION_WIDTH = 80;
const TONES = { destructive: "#ff3b30", neutral: "#8e8e93", accent: "#007aff" };

export function SwipeRow({ actions, children }: { actions: SwipeAction[]; children: ReactNode }) {
  const front = useRef<HTMLDivElement>(null);
  const x = useRef(0);
  const anim = useRef<Stop | null>(null);
  const armed = useRef(false); // past the full-swipe point
  const swiped = useRef(false); // the click that follows a swipe isn't a tap
  const revealed = actions.length * ACTION_WIDTH;

  const apply = (v: number) => {
    x.current = v;
    if (front.current) front.current.style.transform = `translate3d(${v}px,0,0)`;
  };
  const settle = (to: number, velocity = 0) => {
    anim.current?.();
    anim.current = spring(x.current, to, apply, { velocity });
  };
  const run = (a: SwipeAction) => {
    settle(0);
    a.onAction();
  };

  const drag = useRef<{ id: number; x0: number; y0: number; base: number; horizontal?: boolean; tracker: ReturnType<typeof velocityTracker> } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    anim.current?.();
    swiped.current = false;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: x.current, tracker: velocityTracker() };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    if (d.horizontal === undefined) {
      if (Math.hypot(dx, e.clientY - d.y0) < 8) return;
      d.horizontal = Math.abs(dx) > Math.abs(e.clientY - d.y0);
      if (d.horizontal) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (!d.horizontal) return;
    d.tracker.add(e.clientX);
    const width = front.current?.offsetWidth ?? 320;
    const v = Math.min(0, d.base + dx);
    apply(v);
    const nowArmed = -v > width * 0.6;
    if (nowArmed !== armed.current) {
      armed.current = nowArmed;
      euclid.haptics.impact("medium"); // the tick you feel in Mail as a full swipe arms
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.horizontal || d.id !== e.pointerId) return;
    swiped.current = true;
    if (armed.current) {
      armed.current = false;
      const width = front.current?.offsetWidth ?? 320;
      anim.current = spring(x.current, -width, apply, { onDone: () => run(actions[0]!) });
      return;
    }
    const speed = d.tracker.speed();
    settle(x.current < -revealed / 2 || speed < -500 ? -revealed : 0, speed);
  };

  return (
    <div style={{ position: "relative", overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, display: "flex", justifyContent: "flex-end" }}>
        {actions.map((a, i) => (
          <button
            key={i}
            onClick={() => run(a)}
            style={{
              width: ACTION_WIDTH,
              border: 0,
              color: "#fff",
              background: TONES[a.tone ?? (i === 0 ? "destructive" : "neutral")],
              font: "500 15px/1.2 system-ui, -apple-system, sans-serif",
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
      <div
        ref={front}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          if (swiped.current) {
            swiped.current = false;
            e.stopPropagation();
            return;
          }
          // A tap on an open row closes it instead of activating what's under the finger.
          if (x.current < -1) {
            e.stopPropagation();
            settle(0);
          }
        }}
        style={{ position: "relative", background: "var(--euclid-row, Canvas)", touchAction: "pan-y", willChange: "transform" }}
      >
        {children}
      </div>
    </div>
  );
}
