// Horizontal drags that iOS can't take away. Pointer events alone aren't enough on iPhone: once a finger moves, WebKit
// may decide the gesture is a scroll and cancel it. With touch events we claim the gesture (preventDefault on a
// non-passive touchmove) as soon as it's clearly sideways. Mice use pointer events.
import { useEffect, useRef, type RefObject } from "react";

export type DragHandlers = {
  /** Return false to ignore this drag (e.g. it didn't start at the edge). */
  start: (x: number, y: number) => boolean;
  move: (dx: number, x: number) => void;
  end: () => void;
};

/** Calls the handlers for drags that turn out horizontal; vertical ones are left to scrolling. */
export function useHorizontalDrag(ref: RefObject<HTMLElement | null>, handlers: DragHandlers) {
  const h = useRef(handlers);
  h.current = handlers;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let drag: { x0: number; y0: number; horizontal?: boolean; id?: number } | null = null;

    const begin = (x: number, y: number, id?: number) => {
      drag = h.current.start(x, y) ? { x0: x, y0: y, id } : null;
    };
    const update = (x: number, y: number, claim: () => void) => {
      if (!drag) return;
      const dx = x - drag.x0;
      if (drag.horizontal === undefined) {
        if (Math.hypot(dx, y - drag.y0) < 8) return;
        drag.horizontal = Math.abs(dx) > Math.abs(y - drag.y0);
        if (!drag.horizontal) {
          drag = null;
          return;
        }
      }
      claim();
      h.current.move(dx, x);
    };
    const finish = () => {
      if (drag?.horizontal) h.current.end();
      drag = null;
    };

    const onTouchStart = (e: TouchEvent) => e.touches.length === 1 && begin(e.touches[0]!.clientX, e.touches[0]!.clientY);
    const onTouchMove = (e: TouchEvent) => update(e.touches[0]!.clientX, e.touches[0]!.clientY, () => e.cancelable && e.preventDefault());
    const onPointerDown = (e: PointerEvent) => e.pointerType === "mouse" && begin(e.clientX, e.clientY, e.pointerId);
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || drag?.id !== e.pointerId) return;
      update(e.clientX, e.clientY, () => el.hasPointerCapture(e.pointerId) || el.setPointerCapture(e.pointerId));
    };
    const onPointerUp = (e: PointerEvent) => e.pointerType === "mouse" && finish();

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", finish);
    el.addEventListener("touchcancel", finish);
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", finish);
      el.removeEventListener("touchcancel", finish);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
    };
  }, [ref]);
}
