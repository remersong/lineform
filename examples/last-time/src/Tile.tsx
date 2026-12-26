import { lineform } from "@lineform/sdk";
import { useRef, useState } from "react";
import { age, dueLine, status, type Thing } from "./model";

const FILL = { fresh: "bg-fresh/25 dark:bg-fresh/20", due: "bg-due/35 dark:bg-due/20", late: "bg-late/0", never: "bg-transparent", untimed: "bg-transparent" };
const EDGE = { fresh: "bg-fresh", due: "bg-due", late: "bg-late", never: "bg-transparent", untimed: "bg-transparent" };
const HOLD_MS = 450;
// After a hold opens details, ignore the tap that the same finger lifting can produce (on any tile: the sheet moves
// things around under the finger).
let ignoreTapsUntil = 0;

/**
 * One thing, as a glass that drains: full right after you do it, empty when it's due. Tap = done today;
 * press and hold = details.
 */
export function Tile({ thing, justDone, onDone, onOpen }: { thing: Thing & { id: string }; justDone: boolean; onDone: () => void; onOpen: () => void }) {
  const s = status(thing);
  const { count, unit } = age(s.elapsed);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number; fired: boolean } | null>(null);
  const [pressed, setPressed] = useState(false);

  const late = s.state === "late";
  const cancel = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    setPressed(false);
  };

  return (
    <button
      className={`tile relative flex h-44 flex-col overflow-hidden rounded-[22px] p-4 text-left transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fresh ${
        pressed ? "scale-[0.97]" : ""
      } ${late ? "bg-late/10 ring-1 ring-late/30" : "bg-raised ring-1 ring-line"}`}
      aria-label={`${thing.name}, ${s.elapsed === null ? "never done" : count === "Today" ? "done today" : `${count} ${unit} ago`}, ${dueLine(thing, s)}. Tap to mark done today.`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (hold.current) clearTimeout(hold.current.timer);
        setPressed(true);
        hold.current = {
          x: e.clientX,
          y: e.clientY,
          fired: false,
          timer: setTimeout(() => {
            hold.current!.fired = true;
            ignoreTapsUntil = Date.now() + 600;
            lineform.haptics.selection();
            setPressed(false);
            onOpen();
          }, HOLD_MS),
        };
      }}
      onPointerMove={(e) => {
        const h = hold.current;
        if (h && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 10) cancel(); // scrolling, not pressing
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onClick={() => {
        if (hold.current?.fired || Date.now() < ignoreTapsUntil) return;
        onDone();
      }}
    >
      {/* The level. */}
      <div className={`fill absolute inset-x-0 bottom-0 ${FILL[s.state]}`} style={{ height: `${s.level * 100}%` }} aria-hidden>
        <div className={`h-[3px] ${EDGE[s.state]}`} />
      </div>

      <div className="relative flex items-start gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden text-[22px] leading-none">{thing.emoji ?? "•"}</span>
        <span className="line-clamp-2 flex-1 text-[15px] leading-snug font-medium">{thing.name}</span>
      </div>

      <div className="relative mt-auto">
        <div key={justDone ? "done" : "idle"} className={`flex items-baseline gap-1.5 ${justDone ? "pop" : ""}`}>
          <span className={`font-count text-[44px] leading-none font-semibold tracking-tight tabular-nums ${late ? "text-late" : ""}`}>{count}</span>
          {unit && <span className={`font-count text-[15px] font-medium ${late ? "text-late" : "text-muted"}`}>{unit}</span>}
        </div>
        <p className={`mt-1 text-[13px] ${late ? "font-medium text-late" : "text-muted"}`}>{dueLine(thing, s)}</p>
      </div>
    </button>
  );
}
