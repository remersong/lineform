// The landing page's demos of Lineform itself (Landing.tsx): the version history, the iPhone app, and sharing. Buttons and
// behavior follow the real ones: Manage.tsx, Runner.tsx and Invite.tsx here, AppCapsule, Switcher and Library in apps/ios.
import { shade, type IconDesign } from "@lineform/contracts";
import { ChevronDown, Play, RotateCcw, Rocket } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { NAME } from "../brand";
import { DesignIcon, tilePath } from "../icon";

const INK = "#17181b";
const BLUE = "#1d4ed8";
const focus = "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8]";
const solid = `inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1d4ed8] px-4 text-[15px] font-semibold text-white hover:brightness-110 active:scale-[0.98] ${focus}`;
const quiet = `inline-flex h-11 items-center gap-2 rounded-xl px-4 text-[15px] font-semibold ring-[1.5px] ring-inset ring-[#17181b] hover:bg-black/5 active:scale-[0.98] ${focus}`;
const PEOPLE = [["Sam", "#7c3aed"], ["Joe", "#0b7285"], ["Eva", "#b4235f"]] as const;

const Face = ({ who, size = 34 }: { who: number; size?: number }) => (
  <span className="grid shrink-0 place-items-center rounded-full border-[3px] border-white font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: PEOPLE[who]![1] }}>{PEOPLE[who]![0][0]}</span>
);

const Phone = ({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) => (
  <div className={`relative flex w-[290px] max-w-full flex-col overflow-hidden rounded-[44px] border-[7px] bg-white ${className}`} style={{ borderColor: INK, ...style }}>
    <span className="absolute top-2.5 left-1/2 z-30 h-[22px] w-[80px] -translate-x-1/2 rounded-full" style={{ background: INK }} />
    {children}
  </div>
);

// --- Versions: the line is the app's history ---

const VERSIONS = [
  { at: 5, says: "A list of the house's chores", asked: "Make an app for our house's chores" },
  { at: 27, says: "Whose turn it is", asked: "Say whose turn it is" },
  { at: 49, says: "Late chores first, in red", asked: "Put late chores at the top, in red" },
  { at: 78, says: "Skip a turn when you're away", asked: "Let people skip a turn when they're away" },
];
const DRAFT = 3;
const LIFT = 84; // how far the draft's track rises

export function VersionsDemo() {
  const [seen, setSeen] = useState(DRAFT);
  const [live, setLive] = useState(2);
  const [draft, setDraft] = useState(true); // version 4 hasn't been live yet
  const v = VERSIONS[seen]!;
  const isDraft = seen === DRAFT && draft;
  const use = () => {
    setLive(seen);
    if (seen === DRAFT) setDraft(false);
  };
  const lift = (i: number) => (i === DRAFT ? -LIFT : 0);

  return (
    <div>
      <div className="relative" style={{ height: LIFT + 76 }}>
        {/* The main track is the page's line on wide screens. */}
        <div className="absolute inset-x-0 h-4 rounded-full bg-[#ee623b] lg:hidden" style={{ top: LIFT + 16 }} />
        {/* The draft's side track, which rejoins once it's live. */}
        <div className="absolute rounded-tl-[34px] border-t-16 border-l-16 border-[#f3863c]" style={{ left: "60%", width: "18%", top: 16, height: LIFT + 1 }} />
        <div className={`absolute rounded-tr-[34px] border-t-16 border-r-16 transition-colors duration-500 ${draft ? "border-[#ecedef]" : "border-[#f3863c]"}`} style={{ left: "78%", width: "17%", top: 16, height: LIFT + 1 }} />
        {VERSIONS.map((x, i) => (
          <button key={i} aria-label={`Version ${i + 1}: ${x.says}`} aria-pressed={seen === i} onClick={() => setSeen(i)} className={`absolute grid size-12 -translate-x-1/2 place-items-center rounded-full border-[6px] border-[#17181b] text-[18px] font-semibold transition-transform hover:scale-110 motion-reduce:transition-none ${seen === i ? "bg-[#17181b] text-white" : "bg-white"} ${focus}`} style={{ left: `${x.at}%`, top: LIFT + lift(i) }}>{i + 1}</button>
        ))}
        {/* Everyone who uses the app, on the version that's live. */}
        <div aria-hidden className="absolute flex w-24 -translate-x-1/2 justify-center -space-x-3 transition-[left,top] duration-700 ease-in-out motion-reduce:transition-none" style={{ left: `${VERSIONS[live]!.at}%`, top: LIFT + lift(live) - 38 }}>
          {PEOPLE.map((_, i) => <Face key={i} who={i} />)}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-x-16 gap-y-4 lg:grid-cols-[1fr_290px]">
        <div aria-live="polite" className="max-lg:min-h-[345px] max-[23.75rem]:min-h-[485px] lg:pt-6">
          <p className="text-[30px] leading-tight font-semibold tracking-[-0.03em]">Version {seen + 1}{isDraft ? ", a draft" : seen === live ? ", live" : ""}</p>
          <p className="mt-1 text-[19px] text-black/75">{v.says}</p>
          <div className="mt-5 flex min-h-11 flex-wrap gap-2.5">
            {isDraft && <button className={solid} onClick={use}><Rocket className="size-4" /> Use this version</button>}
            {!isDraft && seen !== live && <button className={quiet} onClick={use}><RotateCcw className="size-4" /> Go back to this version</button>}
          </div>
          <p className="mt-6 max-w-[42ch] text-[18px] text-pretty">
            {isDraft
              ? `Only you can see this one. Sam, Joe and Eva are still on version ${live + 1}. Try it: skip a turn on the phone. It's test data, so nothing real changes.`
              : seen === live
                ? "This is what Sam, Joe and Eva have. They didn't install or update anything."
                : `Everyone's on version ${live + 1}, but this one is kept. Going back takes a second, and the chores stay as they are.`}
          </p>
          <p className="mt-6 max-w-[42ch] text-[16px] text-black/70">What someone told their AI to get it: “{v.asked}.”</p>
        </div>
        <Phone className="h-[390px] lg:h-[440px]">
          {isDraft && <p className="flex items-end gap-2 bg-[#ffe9a8] px-5 pt-10 pb-2.5 text-[13.5px] leading-snug font-medium"><Play className="mb-0.5 size-3.5 shrink-0" /> Trying version 4 with test data</p>}
          <Chores key={seen} version={seen} className={isDraft ? "pt-5" : "pt-14"} />
        </Phone>
      </div>
    </div>
  );
}

const CHORES = [{ name: "Dishes", who: 1 }, { name: "Trash", who: 0 }, { name: "Feed the cat", who: 2, late: true }];

function Chores({ version, className }: { version: number; className: string }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const rows = version >= 2 ? [...CHORES].sort((a, b) => Number(!!b.late) - Number(!!a.late)) : CHORES;
  return (
    <div className={`px-5 ${className}`}>
      <p className="text-[28px] font-semibold tracking-[-0.03em]">{version ? "Tonight" : "Chores"}</p>
      <ul className="mt-2">
        {rows.map((c) => {
          const who = (c.who + (skipped.includes(c.name) ? 1 : 0)) % 3;
          const late = version >= 2 && c.late;
          return (
            <li key={c.name} className={`flex min-h-[62px] items-center gap-3 ${late ? "text-[#c21d10]" : ""}`}>
              <span className={`grid size-10 shrink-0 place-items-center rounded-full border-[2.5px] font-semibold ${late ? "border-[#c21d10]" : "border-[#17181b]"}`}>{version ? PEOPLE[who]![0][0] : ""}</span>
              <span className="min-w-0 flex-1 leading-tight">
                <b className="block text-[17px] font-semibold">{c.name}</b>
                {version > 0 && <span className={`text-[14px] ${late ? "" : "text-black/65"}`}>{PEOPLE[who]![0]}'s turn{late && ", late"}</span>}
              </span>
              {version === DRAFT && <button aria-label={`Skip ${PEOPLE[who]![0]}'s turn: ${c.name}`} disabled={skipped.includes(c.name)} onClick={() => setSkipped([...skipped, c.name])} className={`h-9 rounded-full px-3 text-[14px] font-semibold text-[#17181b] ring-[1.5px] ring-[#17181b] disabled:opacity-40 ${focus}`}>Skip</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// --- The iPhone app: the library, the icon in the corner, the dial, and making an icon ---

type App = { name: string; design: IconDesign };
type Fill = IconDesign["fill"]["kind"];
const design = (name: string, color: string, kind: Fill = "solid"): IconDesign => ({ v: 3, mark: { kind: "glyph", name }, layout: "center", size: 0.52, weight: "regular", pattern: "none", fill: kind === "gradient" ? { kind, from: shade(color, 0.35), to: color, angle: 150 } : { kind, color } }) as IconDesign;
const START: App[] = [
  { name: "Turns", design: design("repeat", "#2563eb") },
  { name: "Groceries", design: design("shopping-basket", "#1f9e74") },
  { name: "Garden", design: design("sprout", "#f5c542") },
  { name: "Trips", design: design("tent", "#f43f5e", "gradient") },
  { name: "Band", design: design("guitar", "#a78bfa", "dark") },
];
const MARKS = ["repeat", "house", "cat", "coffee", "star", "heart", "moon", "rocket"];
const COLORS = ["#2563eb", "#1f9e74", "#f5c542", "#f97316", "#ec4899", "#7c3aed"];
const FILLS: [Fill, string][] = [["solid", "Solid"], ["gradient", "Gradient"], ["dark", "Dark"], ["light", "Light"]];

const colorOf = (d: IconDesign) => (d.fill.kind === "gradient" ? d.fill.to : d.fill.color);
const screenOf = (d: IconDesign) => {
  const f = d.fill;
  return f.kind === "gradient" ? `linear-gradient(${f.angle}deg, ${f.from}, ${f.to})` : f.kind === "dark" ? "#16171b" : f.kind === "light" ? shade(f.color, 0.9) : f.color;
};

const W = 306; // inside the phone
const H = 616;
const CORNER = { x: W - 34, y: 66 }; // the middle of the open app's icon
const DISC = 226;
const TRACK = 160;
const angleOf = (i: number, n: number) => ((173 - (76 * i) / (n - 1)) * Math.PI) / 180;

export function HubDemo({ children }: { children: ReactNode }) {
  const [apps, setApps] = useState(START);
  const [open, setOpen] = useState<number | null>(0);
  const [from, setFrom] = useState(CORNER); // where the open app grew from
  const [dial, setDial] = useState<"off" | "held" | "out">("out");
  const [panel, setPanel] = useState(false);
  const [on, setOn] = useState<number | null>(null);
  const timer = useRef(0);
  const wasHeld = useRef(false); // letting go of the dial also counts as a click on the icon, which mustn't open the panel
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const current = open ?? 0;
  const app = apps[current]!;
  const others = apps.map((_, i) => i).filter((i) => i !== open);
  const spot = (i: number) => ({ x: CORNER.x + TRACK * Math.cos(angleOf(i, others.length)), y: CORNER.y + TRACK * Math.sin(angleOf(i, others.length)) });

  const go = (i: number, at: { x: number; y: number }) => {
    setFrom(at);
    setOpen(i);
    setDial("off");
    setOn(null);
    setPanel(false);
  };
  /** The app nearest the finger's direction, or none close to the corner, like the real dial. */
  const under = (e: PointerEvent) => {
    const b = screen.current!.getBoundingClientRect();
    const [dx, dy] = [e.clientX - b.left - CORNER.x, e.clientY - b.top - CORNER.y];
    if (Math.hypot(dx, dy) < 62 || Math.hypot(dx, dy) > DISC + 40) return null;
    const a = Math.atan2(dy, dx);
    return others.map((_, i) => i).reduce((best, i) => (Math.abs(angleOf(i, others.length) - a) < Math.abs(angleOf(best, others.length) - a) ? i : best), 0);
  };
  const release = (pick: number | null) => {
    if (pick === null) return setDial("off"), setOn(null);
    go(others[pick]!, spot(pick));
  };
  const redesign = (d: Partial<{ mark: string; color: string; kind: Fill }>) => {
    const old = app.design;
    const next = design(d.mark ?? (old.mark.kind === "glyph" ? old.mark.name : "repeat"), d.color ?? colorOf(old), d.kind ?? old.fill.kind);
    setApps(apps.map((a, i) => (i === current ? { ...a, design: next } : a)));
  };

  const choice = (picked: boolean) => `grid place-items-center rounded-[13px] ${picked ? "ring-[3px] ring-[#17181b]" : "hover:bg-black/5"} ${focus}`;
  const mark = app.design.mark.kind === "glyph" ? app.design.mark.name : "";

  return (
    <div className="grid grid-cols-1 items-center gap-x-20 gap-y-8 lg:grid-cols-[1fr_320px] lg:pr-14">
      <style>{"@keyframes hub-open{from{clip-path:circle(18px at var(--x) var(--y))}to{clip-path:circle(150% at var(--x) var(--y))}}@keyframes hub-dial{from{transform:scale(.1);opacity:0}}"}</style>
      <div className="contents lg:block">
        <div className="lg:mb-12">{children}</div>
        <div className="max-lg:order-3">
          <h3 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">Your apps are on a dial</h3>
          <p className="mt-2 max-w-[42ch] text-pretty">
            An open app fills the screen, with only its icon in the corner. Hold the icon and the dial rolls out. Slide to another app, let go, and you're in it. Tap the icon to get back to your library.
          </p>
        </div>
        <div className="max-lg:order-4 lg:mt-9">
          <h3 className="text-[26px] leading-tight font-semibold tracking-[-0.02em]">You design the icons</h3>
          <p className="mt-2">Change {app.name}, and watch the phone.</p>
          <div className="mt-5 flex items-center gap-6 sm:gap-8">
            <DesignIcon design={app.design} size={104} />
            <div className="min-w-0 space-y-3">
              <div className="flex max-w-[360px] flex-wrap gap-1" role="group" aria-label="Mark">
                {MARKS.map((m) => <button key={m} aria-label={m} aria-pressed={mark === m} onClick={() => redesign({ mark: m })} className={`size-10 ${choice(mark === m)}`}><DesignIcon design={{ ...design(m, "#ffffff"), markColor: INK, size: 0.6 }} size={36} markOnly /></button>)}
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Color">
                {COLORS.map((c, i) => <button key={c} aria-label={["Blue", "Green", "Yellow", "Orange", "Pink", "Purple"][i]} aria-pressed={colorOf(app.design) === c} onClick={() => redesign({ color: c })} className={`size-10 ${choice(colorOf(app.design) === c)}`}><span className="size-7 rounded-full" style={{ background: c }} /></button>)}
              </div>
              <div className="-ml-1 flex flex-wrap gap-1" role="group" aria-label="Background">
                {FILLS.map(([k, label]) => <button key={k} aria-pressed={app.design.fill.kind === k} onClick={() => redesign({ kind: k })} className={`h-9 px-3 text-[15px] font-medium ${choice(app.design.fill.kind === k)}`}>{label}</button>)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <Phone className="!w-[320px] !max-w-none !rounded-[50px] max-lg:order-2 max-[380px]:-ml-5" style={{ height: H + 14 }}>
        <div ref={screen} className="absolute inset-0 touch-pan-y overflow-hidden select-none">
          <Library apps={apps} covered={open !== null} onOpen={go} />
          {open !== null && (
            <div key={open} className="absolute inset-0 motion-safe:animate-[hub-open_.5s_cubic-bezier(.3,.7,.2,1)]" style={{ background: screenOf(app.design), "--x": `${from.x}px`, "--y": `${from.y}px` } as CSSProperties}>
              <p className="absolute top-[50px] left-6 text-[26px] font-semibold tracking-[-0.03em]" style={{ color: app.design.fill.kind === "dark" ? "#fff" : app.design.fill.kind === "light" || colorOf(app.design) === "#f5c542" ? INK : "#fff" }}>{app.name}</p>
              <div className={`absolute bottom-4 -left-8 transition-opacity duration-300 ${dial === "off" ? "opacity-90" : "opacity-15"}`}><DesignIcon design={{ ...app.design, size: 0.8, weight: "thin" }} size={330} markOnly /></div>
            </div>
          )}

          {panel && open !== null && (
            <>
              <button aria-label="Close the panel" className="absolute inset-0 bg-black/20" onClick={() => setPanel(false)} />
              <div className="absolute top-[38px] right-2 w-[262px] overflow-hidden rounded-[22px] bg-[#fffaf6] shadow-[0_14px_40px_rgba(0,0,0,.25)]">
                <div className="flex h-[58px] items-center gap-2 border-b border-[#d4431b]/20 bg-[#d4431b]/10 pl-3">
                  <button onClick={() => { setPanel(false); setOpen(null); }} className={`flex h-9 items-center gap-1.5 rounded-[11px] bg-[#d4431b] px-3 text-[14px] font-semibold text-white ${focus}`}>Library</button>
                  {others.slice(0, 2).map((i) => <button key={i} aria-label={`Switch to ${apps[i]!.name}`} onClick={() => go(i, { x: 170, y: 66 })} className={focus}><DesignIcon design={apps[i]!.design} size={30} /></button>)}
                </div>
                <p className="px-4 py-3 leading-tight"><b className="block text-[16px] font-semibold">{app.name}</b><span className="text-[13px] text-black/65">Version 3</span></p>
              </div>
            </>
          )}

          {dial !== "off" && open !== null && (
            <div className="absolute inset-0 bg-black/55" onPointerMove={(e) => setOn(under(e))} onPointerLeave={() => dial === "out" && setOn(null)} onClick={(e) => release(under(e as unknown as PointerEvent))}>
              <div className="absolute motion-safe:animate-[hub-dial_.35s_cubic-bezier(.2,1.2,.4,1)]" style={{ left: CORNER.x - DISC, top: CORNER.y - DISC, width: DISC * 2, height: DISC * 2 }}>
                <svg aria-hidden viewBox={`${-DISC} ${-DISC} ${DISC * 2} ${DISC * 2}`} className="absolute inset-0">
                  <circle r={DISC} fill="#1c1d20" />
                  {Array.from({ length: 90 }, (_, i) => <line key={i} x1={DISC - (i % 5 ? 9 : 13)} x2={DISC - 3} transform={`rotate(${i * 4})`} stroke="#fff" strokeOpacity={i % 5 ? 0.18 : 0.38} strokeWidth="1.3" />)}
                  {on !== null && <line x2={DISC - 16} transform={`rotate(${(angleOf(on, others.length) * 180) / Math.PI})`} stroke="#fff" strokeOpacity=".5" strokeWidth="2" />}
                  {others.map((_, i) => <line key={i} x1={DISC - 20} x2={DISC - 3} transform={`rotate(${(angleOf(i, others.length) * 180) / Math.PI})`} stroke="#fff" strokeOpacity={on === i ? 1 : 0.55} strokeWidth="3" strokeLinecap="round" />)}
                </svg>
              </div>
              {others.map((a, i) => (
                <button key={a} aria-label={`Switch to ${apps[a]!.name}`} onFocus={() => setOn(i)} onClick={(e) => { e.stopPropagation(); release(i); }} className={`absolute -translate-1/2 transition-transform duration-200 motion-reduce:transition-none ${on === i ? "scale-125" : ""} ${focus}`} style={{ left: spot(i).x, top: spot(i).y }}><DesignIcon design={apps[a]!.design} size={42} /></button>
              ))}
              <p className="pointer-events-none absolute inset-x-0 text-center text-white" style={{ top: CORNER.y + DISC + 34 }}>
                <b className="block text-[27px] font-bold tracking-[-0.02em]">{on === null ? "Switch to…" : apps[others[on]!]!.name}</b>
                <span className="text-[14px] text-white/75">{on === null ? "Slide along the dial" : dial === "held" ? "Let go to open" : "Tap to open"}</span>
              </p>
            </div>
          )}

          {open !== null && (
            <button
              aria-label={`${app.name} menu`}
              className={`absolute z-20 -translate-1/2 touch-none ${focus}`}
              style={{ left: CORNER.x, top: CORNER.y }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                clearTimeout(timer.current);
                wasHeld.current = false;
                if (dial === "off") timer.current = window.setTimeout(() => ((wasHeld.current = true), setPanel(false), setDial("held")), 280);
              }}
              onPointerMove={(e) => dial === "held" && setOn(under(e))}
              onPointerUp={(e) => {
                clearTimeout(timer.current);
                if (dial === "held") release(under(e));
              }}
              onPointerCancel={() => { clearTimeout(timer.current); setDial("off"); }}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                if (wasHeld.current) return void (wasHeld.current = false);
                if (dial === "out") release(null);
                else setPanel(!panel);
              }}
            >
              <svg aria-hidden width="46" height="46" viewBox="-3 -3 46 46" className="absolute -top-[3px] -left-[3px]"><path d={tilePath(40)} fill="none" stroke="#fff" strokeWidth="5" /></svg>
              <span className="relative block"><DesignIcon design={app.design} size={40} /></span>
            </button>
          )}
        </div>
      </Phone>
    </div>
  );
}

/** The library: tiles whose cut corner holds the app's icon, with its mark on a wash of its color. */
function Library({ apps, covered, onOpen }: { apps: App[]; covered: boolean; onOpen: (i: number, at: { x: number; y: number }) => void }) {
  return (
    <div inert={covered} className="absolute inset-0 bg-[#fff6ef]">
      <div className="flex h-[132px] items-end bg-[linear-gradient(160deg,#ee6a35,#d4431b_60%)] px-5 pb-4 text-white">
        <img src="/logo.svg" alt="" className="size-8 brightness-0 invert" />
        <p className="flex-1 text-center text-[19px] font-semibold">Library <ChevronDown className="mx-auto -mt-1 size-4" /></p>
        <span className="grid size-8 place-items-center rounded-full bg-white text-[14px] font-semibold text-[#d4431b]">S</span>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-3 p-4">
        {apps.slice(0, 4).map((a, i) => (
          <button key={a.name} onClick={() => onOpen(i, { x: i % 2 ? 226 : 80, y: i < 2 ? 220 : 420 })} className={`text-left active:scale-[0.97] ${focus}`}>
            <span className="relative block h-[158px]">
              <svg aria-hidden viewBox="0 0 131 158" className="absolute inset-0"><path d="M20 0H111A20 20 0 0 1 131 20V108A9 9 0 0 1 122 117H101A11 11 0 0 0 90 128V149A9 9 0 0 1 81 158H20A20 20 0 0 1 0 138V20A20 20 0 0 1 20 0Z" fill={shade(colorOf(a.design), 0.78)} /></svg>
              <span className="absolute top-6 left-6"><DesignIcon design={{ ...a.design, markColor: colorOf(a.design), size: 0.8 }} size={82} markOnly /></span>
              <span className="absolute right-0 bottom-0"><DesignIcon design={a.design} size={35} /></span>
            </span>
            <b className="mt-1.5 block pl-0.5 text-[15px] font-semibold">{a.name}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

// --- Sharing: two phones on the same line ---

const TURNS = design("repeat", "#2563eb");

export function ShareDemo() {
  const [stage, setStage] = useState<"alone" | "sent" | "joined">("alone");
  const [turns, setTurns] = useState([0, 1]);
  const [pulse, setPulse] = useState<{ n: number; back: boolean }>({ n: 0, back: false });
  const send = (back = false) => setPulse((p) => ({ n: p.n + 1, back }));
  const done = (chore: number, by: number) => {
    setTurns(turns.map((t, i) => (i === chore ? 1 - t : t)));
    send(by === 1);
  };
  const board = (me: number) => (
    <div className="px-2 pt-12 sm:px-5 sm:pt-14">
      <p className="text-[28px] font-semibold tracking-[-0.03em]">Tonight</p>
      <p className="text-[14px] text-black/65">{stage === "joined" ? `You and ${PEOPLE[1 - me]![0]}` : "Just you"}</p>
      <ul className="mt-3 space-y-2.5">
        {["Dishes", "Trash"].map((name, i) => {
          const who = stage === "joined" ? turns[i]! : me;
          return (
            <li key={name} className={`rounded-[18px] p-3 transition-colors sm:p-3.5 duration-500 ${who === me ? "bg-[#17181b] text-white" : "bg-[#f1f2f4]"}`}>
              <b className="block text-[19px] leading-tight font-semibold">{name}</b>
              <span className="text-[15px]">{who === me ? "Your turn" : `${PEOPLE[who]![0]}'s turn`}</span>
              {who === me && stage === "joined" && <button onClick={() => done(i, me)} aria-label={`${name}: done`} className="mt-2.5 block h-10 w-full rounded-xl bg-white text-[15px] font-semibold text-[#17181b] active:scale-[0.98] focus-visible:outline-3 focus-visible:-outline-offset-4 focus-visible:outline-[#1d4ed8]">Done</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );

  return (
    <div className="relative grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-[290px_1fr_290px] lg:gap-x-0">
      <style>{"@keyframes share-pulse{from{left:0;opacity:1}90%{opacity:1}to{left:100%;opacity:0}}"}</style>
      <div aria-hidden className="absolute top-[230px] right-1/4 left-1/4 h-4 bg-[#faa52a] lg:hidden" />
      <div className="relative"><p className="mb-3 text-[18px] font-semibold">Your phone</p><Phone className="h-[400px] max-lg:w-full max-lg:max-w-[290px] lg:h-[440px]">{board(0)}</Phone></div>
      <div className="relative flex min-h-[90px] flex-col max-lg:order-last max-lg:col-span-2">
        {/* What travels along the line between the phones. */}
        {pulse.n > 0 && <span key={pulse.n} aria-hidden className="absolute top-1/2 z-10 size-8 -translate-1/2 rounded-full border-[6px] border-[#17181b] bg-white opacity-0 motion-safe:animate-[share-pulse_.6s_ease-in-out] max-lg:hidden" style={{ animationDirection: pulse.back ? "reverse" : "normal" }} />}
        <div aria-live="polite" className="lg:absolute lg:inset-x-0 lg:top-[calc(50%+50px)] lg:px-8 lg:text-center">
          {stage === "alone" ? (
            <button className={solid} onClick={() => { setStage("sent"); send(); }}>Send Joe a link</button>
          ) : (
            <p className="mx-auto max-w-[30ch] text-[18px] text-pretty">{stage === "sent" ? "Joe has your link. Now you're Joe: join." : "Press Done on either phone, and watch the other one."}</p>
          )}
        </div>
      </div>
      <div className="relative">
        <p className="mb-3 text-[18px] font-semibold">Joe's phone</p>
        <Phone className="h-[400px] max-lg:w-full max-lg:max-w-[290px] lg:h-[440px]">
          {stage === "joined" ? board(1) : stage === "sent" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-5 px-3 text-center sm:px-6">
              <DesignIcon design={TURNS} size={84} />
              <p><span className="block text-[25px] font-semibold tracking-[-0.02em]">Turns</span><span className="text-[15px] text-black/70">Sam invited you to use this app.</span></p>
              <button className={`${solid} w-full`} style={{ background: BLUE }} onClick={() => { setStage("joined"); send(true); }}>Join Turns</button>
            </div>
          ) : (
            <p className="grid flex-1 place-items-center px-4 text-center sm:px-10 text-[15px] text-black/60">Joe doesn't have {NAME} or the app yet.</p>
          )}
        </Phone>
      </div>
    </div>
  );
}
