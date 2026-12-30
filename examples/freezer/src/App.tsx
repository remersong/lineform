import { lineform, type Doc } from "@lineform/sdk";
import { Sheet } from "@lineform/ui";
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { putBack, putIn, takeOne, useItems } from "./data";
import { COLORS, KINDS, type Item, type Kind } from "./items";
import { Pack } from "./Pack";

const UNDO_MS = 6000;
/** Three across a phone, more on a computer. */
const fits = () => Math.min(5, Math.max(3, Math.floor(innerWidth / 150)));

export function App() {
  const { data, loading, error } = useItems();
  const [adding, setAdding] = useState(false);
  const [took, setTook] = useState<Doc<Item> | null>(null);
  const [failed, setFailed] = useState(false);
  const [perShelf, setPerShelf] = useState(fits);
  useEffect(() => {
    const resized = () => setPerShelf(fits());
    addEventListener("resize", resized);
    return () => removeEventListener("resize", resized);
  }, []);
  const now = Date.now();
  const items = data ?? [];
  // What was here when the door opened. Anything after that drops onto its shelf, whoever put it in.
  const seen = useRef<Set<string> | null>(null);
  if (data && !seen.current) seen.current = new Set(data.map((i) => i.id));
  useEffect(() => {
    if (!took) return;
    const t = setTimeout(() => setTook(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [took]);

  const attempt = (work: Promise<unknown>) => work.then(() => setFailed(false), () => setFailed(true));
  function take(i: Doc<Item>) {
    lineform.haptics.impact("medium");
    setTook(i);
    void attempt(takeOne(i));
  }

  if (error) return <p className="grid h-dvh place-items-center p-8 text-center text-[18px]">The freezer didn’t open. Close the app and try again.</p>;
  const shelves = Array.from({ length: Math.max(3, Math.ceil(items.length / perShelf)) }, (_, s) => items.slice(s * perShelf, (s + 1) * perShelf));
  return (
    <div className="inside flex h-dvh flex-col overflow-hidden select-none">
      <Frost />
      <header className="relative z-10 shrink-0 pb-1 pl-6" style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)", paddingRight: "max(24px, var(--lineform-capsule-width, 0px))" }}>
        <h1 className="text-[38px] leading-none font-extrabold tracking-[-0.03em]">Freezer</h1>
        <p className="mt-1.5 text-[16px]" aria-live="polite">{failed ? "That didn’t save. Try again." : loading ? "" : items.length ? "Tap something to take one out" : "Nothing in here yet"}</p>
      </header>
      <main className="flex min-h-0 flex-1 flex-col justify-evenly overflow-x-clip overflow-y-auto px-3.5">
        {!loading && shelves.map((row, s) => (
          <div key={s} className="shrink-0 pt-2">
            <div className="mx-auto grid min-h-[134px] max-w-[860px] items-end gap-x-2" style={{ gridTemplateColumns: `repeat(${perShelf}, minmax(0, 1fr))` }}>
              {row.map((i) => (
                <button key={i.id} onClick={() => take(i)} aria-label={`${i.name}, ${i.count}. Take one out`} className={`min-w-0 px-0.5 active:brightness-95 ${seen.current?.has(i.id) ? "" : "new"}`}>
                  <span key={i.count} className={took?.id === i.id ? "taken block" : "block"}><Pack item={i} now={now} /></span>
                </button>
              ))}
            </div>
            <div className="shelf" />
          </div>
        ))}
      </main>
      <footer className="relative z-10 shrink-0 px-4 pt-3" style={{ paddingBottom: "max(16px, calc(env(safe-area-inset-bottom) + 4px))" }}>
        {took ? (
          <div className="flex h-[58px] items-center justify-between rounded-[18px] bg-white pr-2 pl-5 text-[18px]">
            <span className="truncate">You took {took.name.toLowerCase()}</span>
            <button onClick={() => { setTook(null); void attempt(putBack(took)); }} className="h-11 rounded-[12px] px-4 text-deep active:bg-ice">Put it back</button>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="flex h-[58px] w-full items-center justify-center gap-2 rounded-[18px] bg-deep text-[19px] text-white active:brightness-90"><Plus strokeWidth={3} className="size-5" /> Put something in</button>
        )}
      </footer>
      <Sheet open={adding} onClose={() => setAdding(false)} detents={[0.66]} label="Put something in">
        {adding && <Adding onSave={(item) => { setAdding(false); lineform.haptics.notification("success"); void attempt(putIn(item)); }} />}
      </Sheet>
    </div>
  );
}

function Adding({ onSave }: { onSave: (item: Omit<Item, "at">) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("tub");
  const [color, setColor] = useState(COLORS[0]!);
  const [count, setCount] = useState(1);
  const at = new Date().toISOString();
  return (
    <form className="flex h-full flex-col gap-5 px-5 pt-1" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave({ name: name.trim(), kind, count, color }); }}>
      <input autoFocus aria-label="What is it?" placeholder="What is it?" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} className="h-[54px] w-full rounded-[14px] bg-white px-4 text-[20px] outline-none placeholder:text-ink/45" />
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="What it's in">
        {KINDS.map((k) => (
          <button type="button" key={k.kind} aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)} className="rounded-[16px] bg-white px-5 pt-1 pb-3 aria-pressed:shadow-[inset_0_0_0_3px_#1668c7]"><Pack item={{ name: k.name, kind: k.kind, color, at }} now={Date.now()} /></button>
        ))}
      </div>
      <div className="flex justify-between" role="group" aria-label="Color">
        {COLORS.map((c, i) => <button type="button" key={c} aria-label={["Red", "Green", "Yellow", "Purple", "Pink", "Brown"][i]} aria-pressed={color === c} onClick={() => setColor(c)} className="size-11 rounded-full aria-pressed:shadow-[0_0_0_3px_#f4fafd,0_0_0_6px_#0f2a43]" style={{ background: c }} />)}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label="One fewer" disabled={count < 2} onClick={() => setCount(count - 1)} className="grid size-[54px] place-items-center rounded-[14px] bg-white disabled:opacity-40"><Minus strokeWidth={3} /></button>
        <span className="w-8 text-center text-[24px]" aria-live="polite">{count}</span>
        <button type="button" aria-label="One more" disabled={count > 98} onClick={() => setCount(count + 1)} className="grid size-[54px] place-items-center rounded-[14px] bg-white disabled:opacity-40"><Plus strokeWidth={3} /></button>
        <button disabled={!name.trim()} className="h-[54px] flex-1 rounded-[14px] bg-deep text-[18px] text-white disabled:opacity-40">Put it in</button>
      </div>
    </form>
  );
}

const Frost = () => (
  <svg viewBox="0 0 402 150" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 top-0 h-[150px] w-full" aria-hidden>
    <path d="M0 0 H402 V96 Q386 78 372 104 Q356 70 334 92 Q318 64 292 88 Q270 58 244 78 Q220 60 200 82 Q176 58 152 80 Q128 62 108 90 Q84 66 64 94 Q46 72 30 110 Q14 86 0 118 Z" fill="#fff" opacity=".72" />
  </svg>
);
