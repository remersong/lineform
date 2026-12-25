// Springs for gestures (ADR-026/027): Motion's animate() does the physics; we feed it the finger's speed on release so
// motion continues naturally, and stop it if a new touch interrupts. Only Motion's core is used (no React components),
// which keeps the cost per app down.
import { animate } from "motion";

export type Stop = () => void;

/** iOS-like: quick, no visible bounce. */
export const SNAPPY = { stiffness: 420, damping: 42, mass: 1 };
/** For sheets settling into place: a hint of overshoot. */
export const SETTLE = { stiffness: 320, damping: 32, mass: 1 };

export function spring(from: number, to: number, onUpdate: (v: number) => void, opts: { velocity?: number; config?: typeof SNAPPY; onDone?: () => void } = {}): Stop {
  if (prefersReducedMotion()) {
    onUpdate(to);
    opts.onDone?.();
    return () => {};
  }
  const controls = animate(from, to, { type: "spring", ...(opts.config ?? SNAPPY), velocity: opts.velocity ?? 0, onUpdate, onComplete: opts.onDone });
  return () => controls.stop();
}

const prefersReducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Tracks a pointer's speed (px/s) over its last ~80 ms. */
export function velocityTracker() {
  let samples: { t: number; v: number }[] = [];
  return {
    add(v: number, t = performance.now()) {
      samples.push({ t, v });
      samples = samples.filter((s) => t - s.t < 80);
    },
    speed() {
      if (samples.length < 2) return 0;
      const a = samples[0]!;
      const b = samples[samples.length - 1]!;
      return b.t === a.t ? 0 : ((b.v - a.v) / (b.t - a.t)) * 1000;
    },
  };
}
