// One pedal, large, with its settings for this song. Turn a dial the way you'd turn the real one.
import { lineform, type Doc } from "@lineform/sdk";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type PointerEvent } from "react";
import { PedalArt } from "./PedalArt";
import { said, valueOf, type Control, type Pedal, type Setting } from "./pedals";

export function Focus({ pedal, setting, song, onChange, onMove, onEdit, onClose }: { pedal: Doc<Pedal>; setting: Setting; song: string; onChange: (s: Setting, done: boolean) => void; onMove: (by: 1 | -1) => void; onEdit: () => void; onClose: () => void }) {
  const [held, setHeld] = useState<string | null>(null);
  const turning = useRef<{ from: number; raw: number } | null>(null);
  const put = (c: Control, v: number, done: boolean) => onChange({ ...setting, at: { ...setting.at, [c.id]: v } }, done);
  const flip = (c: Control) => (lineform.haptics.impact("medium"), put(c, (valueOf(setting, c) + 1) % (c.stops?.length ?? 2), true));

  /** The finger's direction from the middle of the dial, in degrees. */
  function aim(e: PointerEvent<SVGGElement>, c: Control) {
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.ownerSVGElement!.getScreenCTM()!.inverse());
    return (Math.atan2(at.x - c.x, c.y - at.y) * 180) / Math.PI;
  }
  const bind = (c: Control) =>
    c.kind === "switch"
      ? { role: "button", tabIndex: 0, "aria-label": `${c.label}, ${said(setting, c)}`, style: { cursor: "pointer" }, onClick: () => flip(c), onKeyDown: (e: React.KeyboardEvent) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), flip(c)) }
      : {
          role: "slider",
          tabIndex: 0,
          "aria-label": c.label,
          "aria-valuemin": 0,
          "aria-valuemax": 10,
          "aria-valuenow": valueOf(setting, c),
          "aria-valuetext": said(setting, c),
          style: { cursor: "grab", touchAction: "none" },
          onPointerDown: (e: PointerEvent<SVGGElement>) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            turning.current = { from: aim(e, c), raw: valueOf(setting, c) };
            setHeld(c.id);
          },
          onPointerMove: (e: PointerEvent<SVGGElement>) => {
            const t = turning.current;
            if (!t || held !== c.id) return;
            const now = aim(e, c);
            const by = ((now - t.from + 540) % 360) - 180;
            t.from = now;
            t.raw = Math.max(-0.5, Math.min(10.5, t.raw + by / 30));
            const v = Math.max(0, Math.min(10, Math.round(t.raw * 4) / 4));
            if (v === valueOf(setting, c)) return;
            lineform.haptics.selection();
            put(c, v, false);
          },
          onPointerUp: () => (turning.current && onChange(setting, true), (turning.current = null), setHeld(null)),
          onPointerCancel: () => (turning.current && onChange(setting, true), (turning.current = null), setHeld(null)),
          onKeyDown: (e: React.KeyboardEvent) => {
            const by = { ArrowUp: 0.25, ArrowRight: 0.25, ArrowDown: -0.25, ArrowLeft: -0.25 }[e.key];
            if (by) (e.preventDefault(), put(c, Math.max(0, Math.min(10, valueOf(setting, c) + by)), true));
          },
        };
  return (
    <div className="board fixed inset-0 z-20 flex flex-col" role="dialog" aria-label={pedal.name} style={{ paddingTop: "max(10px, var(--lineform-safe-top, env(safe-area-inset-top)))" }}>
      <div className="flex shrink-0 items-center justify-between pl-3" style={{ paddingRight: "calc(var(--lineform-capsule-width, 0px) + 12px)" }}>
        <button onClick={onClose} className="btn flex items-center gap-1 pl-2"><ChevronLeft size={20} />Board</button>
        <button onClick={onEdit} className="btn">Change this pedal</button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center py-3">
        <PedalArt pedal={pedal} setting={setting} bind={bind} step={() => (lineform.haptics.impact("heavy"), onChange({ ...setting, on: !setting.on }, true))} className={`h-full max-h-[560px] max-w-[378px] select-none ${held ? "held" : ""}`} />
      </div>
      <div className="shrink-0 bg-white px-4 pt-3" style={{ paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
        <div className="flex items-center justify-between">
          <button aria-label="Pedal before" onClick={() => onMove(-1)} className="grid size-11 place-items-center active:opacity-40"><ChevronLeft /></button>
          <p className="min-w-0 truncate text-center font-hand text-[25px] leading-none">{song}</p>
          <button aria-label="Pedal after" onClick={() => onMove(1)} className="grid size-11 place-items-center active:opacity-40"><ChevronRight /></button>
        </div>
        <dl className="flex flex-wrap justify-center gap-x-6 gap-y-1.5 pt-2">
          <div className="text-center"><dt className="text-[15px] font-normal">Pedal</dt><dd className="text-[23px] leading-tight">{setting.on ? "On" : "Off"}</dd></div>
          {pedal.controls.map((c) => <div key={c.id} className={`text-center ${held === c.id ? "text-[#d4290f]" : ""}`}><dt className="text-[15px] font-normal">{c.label || "No name"}</dt><dd className="text-[23px] leading-tight tabular-nums">{said(setting, c)}</dd></div>)}
        </dl>
      </div>
    </div>
  );
}
