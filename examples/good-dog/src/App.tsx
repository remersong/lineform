import { lineform, type Doc } from "@lineform/sdk";
import { Scroll, Sheet } from "@lineform/ui";
import { format } from "date-fns";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { add, ago, lastOf, moodOf, rename, TOO_SOON, undo, useDog, useNow, type Entry, type Kind, type Mood } from "./data";
import { Face } from "./Face";
import "./font.css";

const SAYS: Record<Mood, (name: string) => string> = {
  hungry: (n) => `${n} is hungry`,
  walk: (n) => `${n} wants a walk`,
  awake: (n) => `${n} is happy`,
  asleep: (n) => `${n} is fine`,
};

const UNDO_MS = 8000;

export function App() {
  const { dog, log, loading, error, who } = useDog();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0.35 });
  const [patted, setPatted] = useState(false);
  const [swinging, setSwinging] = useState<Kind | null>(null);
  // What was just logged: its tag offers to take it back for a few seconds.
  const [fresh, setFresh] = useState<Doc<Entry> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [fresh]);
  const rub = useRef({ on: false, x: 0, far: 0 });
  const name = dog?.name ?? "Jagger";
  const mood = moodOf(log, now);

  async function did(kind: Kind) {
    setSwinging(kind);
    setFailed(false);
    if (fresh?.kind === kind) {
      setFresh(null);
      return void undo(fresh).catch(() => setFailed(true));
    }
    const last = lastOf(log, kind);
    if (kind === "fed" && last && now - Date.parse(last.at) < TOO_SOON) {
      const by = who(last.ownerId);
      const answer = await lineform.ui.dialog({
        kind: "alert",
        title: `${by === "you" ? "You" : by} fed ${name} ${ago(last.at, Date.now())}`,
        message: "Count another meal?",
        buttons: [{ id: "yes", label: "Count it" }, { id: "no", label: "Cancel", style: "cancel" }],
      });
      if (answer !== "yes") return;
    }
    lineform.haptics.notification("success");
    try {
      setFresh(await add(kind));
    } catch {
      setFailed(true);
    }
  }

  // The eyes follow your finger, and rubbing back and forth on the head is a pat.
  function move(e: PointerEvent<HTMLDivElement>) {
    const b = e.currentTarget.getBoundingClientRect();
    setLook({ x: Math.max(-1, Math.min(1, ((e.clientX - b.left) / b.width - 0.5) * 2.4)), y: Math.max(-1, Math.min(1, ((e.clientY - b.top) / b.height - 0.4) * 2.4)) });
    const r = rub.current;
    if (!r.on) return;
    r.far += Math.abs(e.clientX - r.x);
    r.x = e.clientX;
    if (r.far > 130 && !patted) {
      setPatted(true);
      lineform.haptics.impact("light");
    }
  }
  const rest = () => {
    rub.current = { on: false, x: 0, far: 0 };
    setPatted(false);
    setLook({ x: 0, y: 0.35 });
  };

  if (error) return <p className="grid h-dvh place-items-center p-8 text-center">Can’t reach the log right now. Pull the app closed and open it again.</p>;
  return (
    <div
      className="relative h-dvh touch-none overflow-hidden"
      onPointerDown={(e) => (rub.current = { on: true, x: e.clientX, far: 0 })}
      onPointerMove={move}
      onPointerUp={rest}
      onPointerCancel={rest}
      onPointerLeave={rest}
    >
      {!loading && <Face mood={mood} look={look} patted={patted} />}
      {!loading && (
        <h1 className="pointer-events-none absolute left-6 text-[36px] leading-[1.02] tracking-[-0.03em]" style={{ top: "calc(env(safe-area-inset-top) + 18px)", right: "max(24px, calc(var(--lineform-capsule-width, 0px) + 8px))" }} aria-live="polite">
          {failed ? "That didn’t save. Tap the tag again." : SAYS[mood](name)}
        </h1>
      )}
      <div className="absolute inset-x-0 bottom-0 h-[212px]">
        <button onClick={() => setOpen(true)} className="absolute inset-x-0 top-0 z-10 flex h-[54px] items-center justify-center bg-collar text-[21px] text-white active:brightness-90" aria-label={`${name}’s day`}>
          <span className="bg-white px-4 py-1 text-ink">{name}</span>
        </button>
        <div className="absolute inset-x-0 top-[44px] flex justify-center gap-5">
          {(["fed", "walk"] as const).map((kind) => (
            <Tag key={kind} kind={kind} last={lastOf(log, kind)} now={now} who={who} undoable={fresh?.kind === kind} swinging={swinging === kind} onEnd={() => setSwinging(null)} onTap={() => void did(kind)} />
          ))}
        </div>
      </div>
      <Day open={open} onClose={() => setOpen(false)} name={name} onRename={(n) => void rename(dog, n)} log={log} who={who} />
    </div>
  );
}

function Tag({ kind, last, now, who, undoable, swinging, onEnd, onTap }: { kind: Kind; last?: Doc<Entry>; now: number; who: (id: string) => string; undoable: boolean; swinging: boolean; onEnd: () => void; onTap: () => void }) {
  return (
    <button onClick={onTap} onAnimationEnd={onEnd} className={`tag relative size-[150px] ${swinging ? "swing" : ""}`} aria-label={undoable ? "Undo" : kind === "fed" ? "Fed the dog" : "Walked the dog"}>
      <svg viewBox="0 0 150 150" className="absolute inset-0" aria-hidden>
        <circle cx="75" cy="12" r="10" fill="none" stroke="#111417" strokeWidth="5" />
        {kind === "fed" ? (
          <circle cx="75" cy="84" r="64" fill="#bcd3e6" stroke="#111417" strokeWidth="5" />
        ) : (
          <path d="M32 24 C46 14 104 14 118 24 C136 40 144 74 136 104 C126 136 100 148 75 148 C50 148 24 136 14 104 C6 74 14 40 32 24 Z" fill="#ffc629" stroke="#111417" strokeWidth="5" />
        )}
        <circle cx="75" cy="30" r="5" fill="#111417" />
      </svg>
      <span className="absolute inset-x-3 top-[50px] text-center">
        <span className="block text-[27px] leading-none tracking-[-0.02em]">{kind === "fed" ? "Fed" : "Walked"}</span>
        <span className="mt-1.5 block text-[14px] leading-[1.15]">{undoable ? <>saved<br />tap to undo</> : last ? <>{ago(last.at, now)}<br />by {who(last.ownerId)}</> : "not yet"}</span>
      </span>
    </button>
  );
}

function Day({ open, onClose, name, onRename, log, who }: { open: boolean; onClose: () => void; name: string; onRename: (n: string) => void; log: Doc<Entry>[]; who: (id: string) => string }) {
  const days = [...new Set(log.map((e) => format(new Date(e.at), "EEEE, MMMM d")))];
  return (
    <Sheet open={open} onClose={onClose} detents={[0.62, 0.92]} label={`${name}’s day`}>
      <div className="flex h-full flex-col px-6 pt-2">
        <div className="flex items-end gap-4">
          <label className="min-w-0 flex-1 text-[15px] text-soft">
            Name
            <input defaultValue={name} maxLength={16} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== name && onRename(e.target.value.trim())} className="block w-full border-b-[3px] border-ink bg-transparent pb-1 text-[30px] tracking-[-0.02em] text-ink outline-none" />
          </label>
          <button onClick={() => void lineform.people.open({ title: `${name}’s people`, message: `Everyone here can see and log ${name}’s meals and walks.` })} className="h-11 shrink-0 bg-ink px-4 text-[16px] text-white active:opacity-80">People</button>
        </div>
        <Scroll className="mt-6">
          {days.map((day) => (
            <section key={day} className="pb-6">
              <h2 className="text-[17px]">{day}</h2>
              <ul>
                {log.filter((e) => format(new Date(e.at), "EEEE, MMMM d") === day).map((e) => (
                  <li key={e.id} className="flex h-12 items-center gap-3 border-b border-ink/15 text-[17px]">
                    <span className={`size-4 ${e.kind === "fed" ? "rounded-full bg-steel" : "bg-brass"} ring-2 ring-ink`} />
                    <span className="flex-1">{e.kind === "fed" ? "Fed" : "Walked"} by {who(e.ownerId)}</span>
                    <span className="text-soft">{format(new Date(e.at), "h:mm a")}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!log.length && <p className="text-[17px]">Tap a tag on the collar after a meal or a walk, and it shows up here.</p>}
        </Scroll>
      </div>
    </Sheet>
  );
}
