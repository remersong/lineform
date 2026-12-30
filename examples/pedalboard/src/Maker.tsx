// Making a pedal, or changing one: the closest box, then the dials where they really are, then what it looks like.
// The pedal stays on screen and is the thing you work on.
import { lineform } from "@lineform/sdk";
import { Segmented } from "@lineform/ui";
import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { PedalArt } from "./PedalArt";
import { ARTS, BOX, FLOOR, inkFor, KNOBS, knob, LETTERS, LIGHTS, PAINTS, place, space, STARTS, toggle, type Control, type LetterId, type Pedal, type Size } from "./pedals";

type Step = "box" | "dials" | "look";
const IDLE = { on: true, at: {} };

export function Maker({ start, isNew, onSave, onDelete, onClose }: { start: Pedal; isNew: boolean; onSave: (p: Pedal) => void; onDelete: () => void; onClose: () => void }) {
  const [p, setP] = useState(start);
  const [step, setStep] = useState<Step>(isNew ? "box" : "dials");
  const [picked, setPicked] = useState<string | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);
  const set = (next: Partial<Pedal>) => setP((was) => ({ ...was, ...next }));
  const change = (id: string, next: Partial<Control>) => setP((was) => ({ ...was, controls: was.controls.map((c) => (c.id === id ? { ...c, ...next } : c)) }));
  const chosen = p.controls.find((c) => c.id === picked);
  const room = space(p);

  const point = (e: PointerEvent<SVGGElement>) => new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.ownerSVGElement!.getScreenCTM()!.inverse());
  const bind = (c: Control) => ({
    role: "button",
    tabIndex: 0,
    "aria-label": `${c.label || "No name"}, ${c.kind}. Arrow keys move it`,
    style: { cursor: "grab", touchAction: "none" },
    onPointerDown: (e: PointerEvent<SVGGElement>) => {
      const at = point(e);
      drag.current = { id: c.id, dx: c.x - at.x, dy: c.y - at.y, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
      setPicked(c.id);
    },
    onPointerMove: (e: PointerEvent<SVGGElement>) => {
      const d = drag.current;
      if (!d || d.id !== c.id) return;
      const at = point(e);
      let { x, y } = place(p.size, at.x + d.dx, at.y + d.dy);
      // Pull into line with the other dials and the middle of the box, as they are on a real one.
      const others = p.controls.filter((o) => o.id !== c.id);
      x = [BOX[p.size].w / 2, ...others.flatMap((o) => [o.x, BOX[p.size].w - o.x])].find((v) => Math.abs(v - x) < 2.2) ?? x;
      y = others.map((o) => o.y).find((v) => Math.abs(v - y) < 2.2) ?? y;
      const wide = (o: Control) => (o.kind === "knob" ? (o.d ?? 16) / 2 : 5);
      if ((x === c.x && y === c.y) || others.some((o) => Math.abs(o.x - x) < wide(o) + wide(c) + 1 && Math.abs(o.y - y) < wide(o) + wide(c) + 7)) return;
      if (!d.moved) lineform.haptics.impact("light");
      d.moved = true;
      change(c.id, { x, y });
    },
    onPointerUp: () => void (drag.current = null),
    onPointerCancel: () => void (drag.current = null),
    onKeyDown: (e: React.KeyboardEvent) => {
      const by = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (e.key === "Enter" || e.key === " ") setPicked(c.id);
      else if (by) change(c.id, place(p.size, c.x + by[0]!, c.y + by[1]!));
      else return;
      e.preventDefault();
    },
  });
  function add(kind: "knob" | "switch") {
    if (!room) return;
    const c = kind === "knob" ? knob("", room.x, room.y) : toggle("", room.x, room.y, ["Up", "Down"]);
    set({ controls: [...p.controls, c] });
    setPicked(c.id);
    lineform.haptics.impact("medium");
  }
  function resize(size: Size) {
    // Keep the dials, moved in proportion to the new box.
    const [a, b] = [BOX[p.size], BOX[size]];
    set({ size, controls: p.controls.map((c) => ({ ...c, ...place(size, (c.x / a.w) * b.w, (c.y / FLOOR(p.size)) * FLOOR(size)) })) });
  }
  const steps: Step[] = ["box", "dials", "look"];
  const last = step === "look";
  const next = () => (last ? onSave({ ...p, name: p.name.trim() || "Untitled" }) : setStep(steps[steps.indexOf(step) + 1]!));
  async function leave() {
    if (p === start) return onClose();
    const buttonId = await lineform.ui.dialog({ kind: "sheet", title: isNew ? "Throw this pedal away?" : "Throw away your changes?", buttons: [{ id: "yes", label: "Throw away", style: "destructive" }, { id: "no", label: "Keep going", style: "cancel" }] });
    if (buttonId === "yes") onClose();
  }

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-white" role="dialog" aria-label={isNew ? "New pedal" : `Change ${start.name}`} style={{ paddingTop: "max(10px, var(--lineform-safe-top, env(safe-area-inset-top)))" }}>
      <div className="flex shrink-0 items-center gap-3 pl-4" style={{ paddingRight: "calc(var(--lineform-capsule-width, 0px) + 16px)" }}>
        <button onClick={() => void leave()} className="h-11 text-[17px] active:opacity-50">Cancel</button>
        <div className="min-w-0 flex-1"><Segmented label="Step" value={step} onChange={setStep} options={[{ value: "box", label: "Box" }, { value: "dials", label: "Dials" }, { value: "look", label: "Look" }]} /></div>
      </div>
      {step === "box" && isNew ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          <h1 className="pb-1 pt-3 text-[26px] leading-tight">Which is closest to yours?</h1>
          <p className="pb-3 text-[16px] font-normal text-[#50565c]">You can move, add and remove dials next.</p>
          <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-5">
            {STARTS.map((s) => <Start key={s.name} name={s.name} make={s.make} onPick={(b) => (lineform.haptics.selection(), set(b), setStep("dials"))} />)}
          </div>
        </div>
      ) : (
        <>
          <div className="grid min-h-0 flex-1 place-items-center bg-[#dfe3e6] py-3" onPointerDown={(e) => e.target === e.currentTarget && setPicked(null)}>
            <PedalArt pedal={p} setting={IDLE} bind={step === "dials" ? bind : undefined} chosen={step === "dials" ? picked : null} className="h-full max-h-[420px] max-w-[370px] select-none" />
          </div>
          <div className={`shrink-0 overflow-y-auto px-4 pt-4 ${last ? "h-[46%]" : "h-[228px]"}`}>
            {step === "box" && (
              <>
                <h1 className="pb-3 text-[20px]">Box size</h1>
                <Choices value={p.size} onPick={resize} options={(Object.keys(BOX) as Size[]).map((k) => ({ id: k, node: <span className="block py-1 text-center">{BOX[k].name}<br /><span className="text-[14px] font-normal">{BOX[k].about}</span></span> }))} />
              </>
            )}
            {step === "dials" && !chosen && (
              <>
                <h1 className="text-[20px]">Match the dials</h1>
                <p className="pb-4 pt-0.5 text-[16px] font-normal text-[#50565c]">{room ? "Drag each one to where it is on your pedal. Tap one to name it." : "There’s no room for another. Remove one, or use a bigger box."}</p>
                <div className="flex gap-2.5">
                  <button disabled={!room} onClick={() => add("knob")} className="btn flex-1">Add a knob</button>
                  <button disabled={!room} onClick={() => add("switch")} className="btn flex-1">Add a switch</button>
                </div>
              </>
            )}
            {step === "dials" && chosen && <Dial key={chosen.id} c={chosen} change={(n) => change(chosen.id, n)} onDone={() => setPicked(null)} onRemove={() => (set({ controls: p.controls.filter((c) => c.id !== chosen.id) }), setPicked(null))} />}
            {last && (
              <div className="flex flex-col gap-5 pb-5">
                <label className="block text-[15px]">Name on the pedal
                  <input value={p.name} onChange={(e) => set({ name: e.target.value })} maxLength={18} placeholder="What does it say on yours?" className="field mt-1" />
                </label>
                <Group name="Color"><div className="flex flex-wrap gap-2">
                  {PAINTS.map((c) => <button key={c} aria-label={`Paint ${c}`} aria-pressed={p.paint === c} onClick={() => set({ paint: c, ink: inkFor(c) })} className="swatch" style={{ background: c }} />)}
                  <label className="swatch relative grid place-items-center overflow-hidden text-[13px]" aria-label="Any color" style={{ background: "conic-gradient(red,#ff0,#0c0,#0cf,#00f,#f0f,red)" }}><input type="color" value={p.paint} onChange={(e) => set({ paint: e.target.value, ink: inkFor(e.target.value) })} className="absolute size-20 opacity-0" /></label>
                </div></Group>
                <Group name="Finish"><Choices value={p.finish} onPick={(finish) => set({ finish })} options={[{ id: "gloss", node: "Gloss" }, { id: "sparkle", node: "Sparkle" }, { id: "brushed", node: "Brushed" }]} /></Group>
                <Group name="Artwork"><Row>{ARTS.map((a) => <button key={a.id} aria-pressed={p.art === a.id} onClick={() => set({ art: a.id })} className="tile w-[74px] shrink-0"><PedalArt pedal={{ ...p, art: a.id, name: " ", controls: [] }} setting={{ on: false, at: {} }} className="h-[88px] w-full" /><span className="text-[13px]">{a.name}</span></button>)}</Row></Group>
                <Group name="Lettering"><Row>{(Object.keys(LETTERS) as LetterId[]).map((l) => <button key={l} aria-pressed={p.lettering === l} onClick={() => set({ lettering: l })} className="tile shrink-0 px-3 py-2 text-[20px]" style={{ fontFamily: `"${LETTERS[l].font}"`, fontWeight: LETTERS[l].weight }}>{LETTERS[l].name}</button>)}</Row></Group>
                <Group name="Knobs"><Choices value={p.knobs} onPick={(k) => set({ knobs: k })} options={KNOBS.map((k) => ({ id: k.id, node: k.name }))} /></Group>
                <Group name="Light"><div className="flex gap-2">{LIGHTS.map((c) => <button key={c} aria-label={`Light ${c}`} aria-pressed={p.light === c} onClick={() => set({ light: c })} className="swatch" style={{ background: c }} />)}</div></Group>
                {!isNew && <button onClick={onDelete} className="btn text-[#c3210f]">Delete this pedal</button>}
              </div>
            )}
          </div>
          <div className="shrink-0 px-4 pt-2" style={{ paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
            <button onClick={next} className="h-[52px] w-full rounded-[10px] bg-[#17181a] text-[18px] text-white active:opacity-80">{last ? (isNew ? "Put it on the board" : "Save") : step === "box" ? "Next: dials" : "Next: look"}</button>
          </div>
        </>
      )}
    </div>
  );
}

function Start({ name, make, onPick }: { name: string; make: () => Pick<Pedal, "size" | "controls">; onPick: (b: Pick<Pedal, "size" | "controls">) => void }) {
  const [box] = useState(make);
  const wide = box.size === "wide";
  return (
    <button onClick={() => onPick(make())} className="flex flex-col items-center gap-1 active:opacity-60" style={{ width: wide ? "48%" : box.size === "mini" ? "48%" : "23%" }}>
      <PedalArt pedal={{ ...box, name: " ", order: 0, paint: "#c9ced2", ink: "#17181a", finish: "gloss", art: "none", lettering: "plain", knobs: "black", light: "#fff" }} setting={{ on: false, at: {} }} style={{ height: BOX[box.size].h * 1.24 }} />
      <span className="text-center text-[14px] leading-tight">{name}</span>
    </button>
  );
}
function Dial({ c, change, onDone, onRemove }: { c: Control; change: (n: Partial<Control>) => void; onDone: () => void; onRemove: () => void }) {
  return (
    <form onSubmit={(e) => (e.preventDefault(), onDone())} className="flex flex-col gap-3">
      <div className="flex items-end gap-2.5">
        <label className="min-w-0 flex-1 text-[15px]">{c.kind === "knob" ? "Knob name" : "Switch name"}
          <input autoFocus={!c.label} value={c.label} onChange={(e) => change({ label: e.target.value })} maxLength={12} placeholder={c.kind === "knob" ? "Volume" : "Mode"} enterKeyHint="done" className="field mt-1" />
        </label>
        <button className="btn">Done</button>
      </div>
      {c.kind === "knob" ? (
        <Choices value={String(c.d ?? 16)} onPick={(d) => change({ d: Number(d) })} options={[{ id: "11", node: "Small" }, { id: "16", node: "Medium" }, { id: "22", node: "Large" }]} />
      ) : (
        <div className="flex gap-2">
          {c.stops!.map((s, i) => <input key={i} aria-label={`Position ${i + 1}`} value={s} maxLength={10} onChange={(e) => change({ stops: c.stops!.map((x, j) => (j === i ? e.target.value : x)) })} className="field min-w-0 flex-1" />)}
          <button type="button" onClick={() => change({ stops: c.stops!.length === 2 ? [c.stops![0]!, "Middle", c.stops![1]!] : [c.stops![0]!, c.stops![2]!] })} className="btn shrink-0 px-3">{c.stops!.length === 2 ? "3-way" : "2-way"}</button>
        </div>
      )}
      <button type="button" onClick={onRemove} className="self-start py-1 text-[16px] text-[#c3210f] active:opacity-50">Remove this {c.kind}</button>
    </form>
  );
}
const Group = ({ name, children }: { name: string; children: ReactNode }) => <section aria-label={name}><h2 className="pb-1.5 text-[15px]">{name}</h2>{children}</section>;
const Row = ({ children }: { children: ReactNode }) => <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">{children}</div>;
function Choices<T extends string>({ value, options, onPick }: { value: T; options: { id: T; node: ReactNode }[]; onPick: (id: T) => void }) {
  return <div className="flex gap-2">{options.map((o) => <button type="button" key={o.id} aria-pressed={o.id === value} onClick={() => (lineform.haptics.selection(), onPick(o.id))} className="tile min-h-11 flex-1 px-1 text-[16px]">{o.node}</button>)}</div>;
}
