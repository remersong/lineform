// The landing page: what people who aren't signed in see at / (see App.tsx). The iPhone and Mac apps aren't out, and it says so.
// One white page with one line running through it (landing-line.tsx): out of the headline, into an app, through what
// happens to the app, and into the logo. Lineform isn't an app builder, so the page starts where the AI stops.
import type { IconDesign } from "@lineform/contracts";
import { ChevronDown } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { NAME } from "../brand";
import { DesignIcon } from "../icon";
import { FEATURES, FILES, LIMITS, NOT_FOR, OWNED, ROLES, SPECS } from "./landing-content";
import { HubDemo, ShareDemo, VersionsDemo } from "./landing-demos";
import { EndMark, LinePage, MARK, PhoneLine, Point, Wire } from "./landing-line";

const INK = "#17181b";
const h2 = "max-w-[18ch] text-[clamp(34px,5vw,64px)] leading-[1.04] font-semibold tracking-[-0.04em] text-balance";
const h3 = "text-[26px] leading-tight font-semibold tracking-[-0.02em]";
const lead = "mt-5 max-w-[60ch] text-[18px] lg:mt-6 lg:text-[20px] leading-[1.5] text-pretty";
const focus = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d4ed8]";
const button = `inline-flex h-13 items-center rounded-full bg-[#17181b] px-7 text-[17px] font-semibold text-white active:scale-[0.98] ${focus}`;
const link = `font-semibold underline decoration-2 underline-offset-4 ${focus}`;
/** Sections with the line down their left side. */
const beside = "relative pl-8 lg:pl-20";

export default function Landing() {
  return (
    <LinePage header={<Header />} className="h-full overflow-x-hidden overflow-y-auto scroll-smooth bg-white text-[17px] leading-[1.55] text-[#17181b] [color-scheme:light] motion-reduce:scroll-auto">
      <div className="relative mx-auto w-full max-w-[1200px] px-5 sm:px-8">
        <div className="relative max-lg:pb-24">
          <PhoneLine className="top-9 bottom-0 left-0" />
          <Hero />
          <WhoDoesWhat />
          <EveryApp />
          <Making />
          <OnYourPhone />
          <Own />
          <Developers />
          <SharingAndCost />
          <Downloads />
        </div>
        <End />
      </div>
    </LinePage>
  );
}

/** Stays at the top. The line under it shows once there's something scrolled beneath. */
function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-transparent bg-white transition-colors group-data-scrolled/page:border-black/10">
      <nav className="mx-auto flex h-[60px] max-w-[1200px] items-center gap-4 px-5 text-[15px] font-medium sm:gap-7 sm:px-8 lg:h-[68px] lg:text-[16px]">
        <a href="#top" className={`mr-auto flex items-center gap-2.5 text-[19px] font-semibold tracking-tight lg:text-[20px] ${focus}`}>
          <img src="/logo.svg" alt="" className="size-7 lg:size-8" />
          <span className="max-[359px]:sr-only">{NAME}</span>
        </a>
        <a href="#making" className={`hidden hover:underline md:block ${focus}`}>How it works</a>
        <a href="#developers" className={`hidden hover:underline md:block ${focus}`}>Developers</a>
        <a href="#cost" className={`hidden hover:underline md:block ${focus}`}>Cost</a>
        <a href="/docs" className={`hover:underline ${focus}`}>Docs</a>
        <a href="#download" className={`hover:underline ${focus}`}>Download</a>
        <a href="/signin" className={`whitespace-nowrap hover:underline ${focus}`}>Sign in</a>
      </nav>
    </header>
  );
}

function Hero() {
  return (
    <section id="top" className="relative">
      <div className="relative pl-8 lg:pl-0">
        <h1 className="pt-7 text-[clamp(42px,8vw,102px)] max-sm:text-[10.6vw] leading-[0.98] font-semibold tracking-[-0.05em] lg:pt-10">
          AI can make you <br />
          an app. <br className="sm:hidden" />
          Then what?
          <span className="relative hidden lg:inline"><Point className="top-[0.72em] left-[0.42em]" /></span>
        </h1>
        <Demo />
      </div>
    </section>
  );
}

/** A name and what it means. On phones the text folds away under the name, or the page would be all lists. */
function Fold({ title, dt, dd, children }: { title: string; dt: string; dd: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <dt className={`font-semibold ${dt}`}>
        <span className="max-lg:hidden">{title}</span>
        <button aria-expanded={open} onClick={() => setOpen(!open)} className={`flex min-h-12 w-full items-center justify-between gap-3 text-left lg:hidden ${focus}`}>
          {title}
          <ChevronDown aria-hidden className={`size-5 shrink-0 text-black/55 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      </dt>
      <dd className={`text-pretty text-black/75 max-lg:pb-3 ${open ? "" : "max-lg:hidden"} ${dd}`}>{children}</dd>
    </>
  );
}

// --- The demo: each thing Lineform does is a line plugged into the app. Pull one out to see what the app loses. On
// phones there's no room for lines beside the app, so they're switches under it. ---

type Key = "saves" | "people" | "shared" | "reminds" | "phone";
const JOBS: [Key, string, string, string][] = [
  ["reminds", "Sends reminders (soon)", "Without reminders, you only find out it's your turn if you open the app.", "#fdc20c"],
  ["shared", "Shares it with other people", "Without sharing, you have your own copy. Joe and Eva can't see it.", "#faa52a"],
  ["people", "Signs people in", "Without accounts, the app can't tell people apart, so it can't say whose turn it is.", "#f3863c"],
  ["saves", "Stores the data", "Without a database, chores are gone the next time you open the app.", "#ee623b"],
  ["phone", "Runs it on your phone", "This is what the AI gives you: code. It still has to be hosted before anyone can use it.", "#e93e3a"],
];
const HOUSE = ["Joe", "You", "Eva"];
const ALL_ON: Record<Key, boolean> = { saves: true, people: true, shared: true, reminds: true, phone: true };

function Demo() {
  const [on, setOn] = useState(ALL_ON);
  const [turns, setTurns] = useState([0, 1, 2]);
  const [last, setLast] = useState<Key | null>(null);
  const flip = (k: Key) => {
    setOn({ ...on, [k]: !on[k] });
    setLast(on[k] ? k : null);
  };
  const off = JOBS.filter(([k]) => !on[k]);
  const note = (last && off.find(([k]) => k === last)?.[2]) ?? off.at(-1)?.[2];

  return (
    <div className="mt-7 grid grid-cols-1 gap-y-8 lg:mt-14 lg:grid-cols-[1fr_1.42fr_290px]">
      <div className="lg:pr-14">
        <p className="max-w-[36ch] text-[18px] lg:text-[20px] leading-[1.5] text-pretty">
          {NAME} runs it. It puts the app on your phone, stores its data, signs in the people you share it with, and keeps every version. It costs $0.
        </p>
        <a href="/start" className={`${button} mt-7`}>Get an app running</a>
      </div>

      <div className="max-lg:order-3 max-lg:max-w-[340px] lg:pt-[52px]">
        {JOBS.map(([k, label, , color]) => (
          <button key={k} role="switch" aria-checked={on[k]} onClick={() => flip(k)} className={`group flex h-12 w-full items-center justify-between gap-4 text-left text-[17px] font-medium lg:h-[60px] lg:text-[18px] ${focus}`}>
            <span className={`shrink-0 ${on[k] ? "" : "text-black/60 line-through"}`}>{label}</span>
            <span className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors lg:hidden ${on[k] ? "" : "!bg-black/20"}`} style={{ background: color }}>
              <span className={`absolute top-[3px] left-[3px] size-6 rounded-full bg-white transition-transform motion-reduce:transition-none ${on[k] ? "translate-x-5" : ""}`} />
            </span>
            {/* On wide screens, the line, and the socket on the phone's edge it pulls out of. */}
            <span className="relative hidden h-4 min-w-10 flex-1 lg:block">
              <span className="absolute inset-y-0 right-0 w-5 rounded-l-full bg-[#ecedef]" />
              <span className={`absolute inset-y-0 left-0 rounded-l-full transition-[right] duration-300 ease-out motion-reduce:transition-none ${on[k] ? "right-0 group-hover:right-2" : "right-[max(45%,28px)] rounded-r-full"}`} style={{ background: color }} />
            </span>
          </button>
        ))}
        <p aria-live="polite" className="mt-3 min-h-[106px] max-[340px]:min-h-[132px] max-w-[42ch] text-[17px] lg:mt-5 lg:min-h-[80px] lg:pr-8 text-pretty">
          {note ?? <>This is Turns, an app for a house's chores. <span className="lg:hidden">Switch something off</span><span className="max-lg:hidden">Pull out a line</span> to see what the app loses, or tap a chore to mark it done.</>}
        </p>
      </div>

      <div className="relative w-[290px] max-w-full max-lg:order-2">
        <Point across className="top-0 left-1/2 max-lg:hidden" />
        {on.phone ? <Phone on={on} turns={turns} pass={(i) => setTurns(turns.map((t, j) => (j === i ? (t + 1) % 3 : t)))} /> : <JustCode />}
        <Point className="top-full left-1/2 max-lg:hidden" />
      </div>
    </div>
  );
}

const TURNS = { v: 3, mark: { kind: "glyph", name: "repeat" }, layout: "center", fill: { kind: "solid", color: INK }, size: 0.52, weight: "regular", pattern: "none" } as IconDesign;

function Phone({ on, turns, pass }: { on: Record<Key, boolean>; turns: number[]; pass: (chore: number) => void }) {
  const chores = ["Dishes", "Trash", "Feed the cat"].map((name, i) => ({ name, i, who: HOUSE[turns[i]!]! })).filter((c) => on.shared || c.i === 1);
  return (
    <div className="relative flex h-[410px] flex-col rounded-[44px] lg:h-[500px] border-[7px] bg-white" style={{ borderColor: INK }}>
      <div className="mx-auto mt-2.5 h-[22px] w-[80px] shrink-0 rounded-full" style={{ background: INK }} />
      <div className="h-[80px] shrink-0 px-3 pt-3">
        {on.reminds && (
          <div className="flex items-center gap-2.5 rounded-[16px] bg-[#f1f2f4] px-3 py-2.5 text-[13px] leading-tight">
            <DesignIcon design={TURNS} size={32} />
            <span><b className="block">Turns</b>{on.people ? "Trash is on you tonight" : "Someone should take the trash out"}</span>
          </div>
        )}
      </div>
      <div className="px-5 pt-2">
        <p className="text-[30px] font-semibold tracking-[-0.03em]">Tonight</p>
        <p className="text-[14px] text-black/65">{!on.shared ? "Just you" : on.people ? "Joe, Eva and you" : "3 people"}</p>
      </div>
      {on.saves ? (
        <div className="mt-3 px-3">
          {chores.map((c) => (
            <button key={c.name} onClick={() => pass(c.i)} aria-label={`${c.name} is done`} className={`flex w-full items-center gap-3 rounded-[14px] px-2 py-2.5 text-left hover:bg-[#f1f2f4] active:scale-[0.98] ${focus}`}>
              <span className={`grid size-10 shrink-0 place-items-center rounded-full border-[2.5px] text-[15px] font-semibold ${on.people && (!on.shared || c.who === "You") ? "border-[#17181b] bg-[#17181b] text-white" : "border-[#17181b]"}`}>
                {on.people ? (on.shared ? c.who : "You")[0] : "?"}
              </span>
              <span className="leading-tight">
                <b className="block text-[17px] font-semibold">{c.name}</b>
                <span className="text-[14px] text-black/65">{!on.people ? "Turn unknown" : !on.shared || c.who === "You" ? "Your turn" : `${c.who}'s turn`}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid flex-1 place-items-center px-8 pb-14 text-center">
          <p><b className="block text-[18px] font-semibold">No chores yet</b><span className="text-[14px] text-black/65">Add your first one</span></p>
        </div>
      )}
    </div>
  );
}

const JustCode = () => (
  <div className="relative h-[410px] overflow-hidden lg:h-[500px] bg-[#f1f2f4] p-5">
    <p className="mb-4 text-[14px] font-semibold">Here's the code for your chores app.</p>
    <pre className="font-mono text-[11px] leading-[1.7] text-black/75">{`export function Tonight() {
  const chores = useChores();
  const next = (c) =>
    people[(c.turn + 1) %
      people.length];

  return (
    <Screen title="Tonight">
      {chores.map((c) => (
        <Row
          key={c.id}
          title={c.name}
          subtitle={
            c.who + "'s turn"
          }
          onTap={() =>
            markDone(c, next(c))
          }
        />
      ))}
    </Screen>
  );
}`}</pre>
  </div>
);

// --- Who does what: the line passes from you, to your AI, to us ---

const SIDES: [string, string[]][] = [
  ["You", ["Say what the app should do", "Decide who can use it", "Choose which version is live"]],
  ["Your AI", ["Writes the code", "Fixes errors", "Makes the changes you ask for"]],
  [NAME, ["Runs the app on phones and the web", "Stores everyone's data", "Signs people in", "Runs the code that needs a server", "Sends reminders, once the iPhone app is out", "Keeps every version"]],
];

function WhoDoesWhat() {
  return (
    <section className={`${beside} pt-16 lg:pt-44`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <h2 className={h2}>We're not an app builder.</h2>
      <p className={lead}>
        Claude and ChatGPT already write good apps, and they keep getting better. {NAME} handles what comes after the code: hosting, a database, accounts, sharing and updates. You can use any AI, change to another one later, or write the code yourself.
      </p>
      <div className="relative mt-9 lg:mt-14 lg:-ml-20 lg:pt-20 lg:pl-20">
        <Point className="top-4 left-2 max-lg:hidden" />
        <Point className="top-4 right-2 max-lg:hidden" />
        <div className="grid gap-x-12 gap-y-7 lg:grid-cols-[1fr_1fr_1.4fr]">
          {SIDES.map(([who, jobs]) => (
            <div key={who} className="relative">
              <span aria-hidden className="absolute -top-[76px] left-0 size-6 rounded-full border-[6px] border-[#17181b] bg-white max-lg:hidden" />
              <h3 className={h3}>{who}</h3>
              <ul className="mt-3 space-y-2">{jobs.map((j) => <li key={j}>{j}</li>)}</ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// --- What an app gets: everything branches off the same line ---

function EveryApp() {
  return (
    <section className="relative pt-20 lg:pt-36">
      <div className="pl-8 lg:pl-0">
        <h2 className={h2}>What every app comes with</h2>
        <p className={`${lead} lg:max-w-[40ch]`}>There's nothing to set up. An app uses the ones it needs.</p>
      </div>
      <div className="relative mt-5 lg:mt-4 lg:pt-24">
        <Point className="top-0 left-1/2 max-lg:hidden" />
        <Point className="top-full left-1/2 max-lg:hidden" />
        <dl className="grid lg:grid-cols-2">
          {FEATURES.map(([t, d], i) => {
            const left = i % 2 === 0;
            return (
              <div key={t} className={`relative pl-9 lg:pb-14 ${left ? "lg:pr-[112px] lg:pl-0" : "lg:translate-y-16 lg:pl-[112px]"}`}>
                <Wire className={`absolute top-[19px] left-[9px] h-2.5 w-4 lg:top-1.5 lg:h-5 lg:w-[72px] ${left ? "lg:right-0 lg:left-auto" : "lg:left-0"}`} />
                <Fold title={t} dt={`text-[19px] leading-[1.45] tracking-[-0.015em] lg:text-[22px] ${left ? "lg:text-right" : ""}`} dd={`max-w-[46ch] lg:mt-1 ${left ? "lg:ml-auto lg:text-right" : ""}`}>{d}</Fold>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}

// --- How an app changes: along here, the line is its history ---

function Making() {
  return (
    <section id="making" className={`${beside} pt-20 lg:pt-44`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <h2 className={h2}>Ask for it. <span className="whitespace-nowrap">Try it.</span> <span className="whitespace-nowrap">Make it live.</span></h2>
      <p className={lead}>
        Every change your AI makes is saved here as a new version. You try it first, and everyone else stays where they are until you say so.
      </p>
      <div className="relative mt-8 lg:mt-14 lg:-ml-20 lg:pr-14 lg:pl-20">
        {/* 108px: the middle of the demo's main track. */}
        <Point className="top-[108px] left-2 max-lg:hidden" />
        <Point className="top-[108px] right-2 max-lg:hidden" />
        <VersionsDemo />
      </div>
      <p className="mt-8 max-w-[60ch] text-[17px] lg:mt-12 lg:text-[19px] text-pretty lg:pr-14">
        It works with Codex, Claude Code, Claude chat, or any chatbot if you copy and paste. <a href="/start" className={link}>Pick your AI</a>
      </p>
    </section>
  );
}

// --- The iPhone app ---

function OnYourPhone() {
  return (
    <section className={`${beside} pt-20 lg:pt-48`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <HubDemo>
        <h2 className={h2}>One place for all of them</h2>
        <p className={lead}>
          Your apps, and the ones people share with you, open in any browser, on your phone or computer. Soon they'll have a home of their own: the {NAME} app for iPhone.
        </p>
        <a href="/download/iphone" className={`${button} mt-7`}>iPhone app, coming soon</a>
      </HubDemo>
    </section>
  );
}

// --- Owning it: loose ends, on purpose. Everything can be unplugged and taken with you ---

function Own() {
  return (
    <section className={`${beside} pt-20 lg:pt-44`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <h2 className="text-[clamp(44px,8vw,102px)] leading-[0.98] font-semibold tracking-[-0.05em]">Make an app. <br />Own it.</h2>
      <div className="relative mt-8 lg:mt-12 lg:-ml-20 lg:pl-20">
        <Point className="top-4 left-2 max-lg:hidden" />
        <Point className="top-4 right-2 max-lg:hidden" />
        <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-4 lg:pr-14">
          {OWNED.map(([t, d], i) => (
            <div key={t} className="relative lg:pt-[calc(76px+var(--drop))]" style={{ "--drop": `${[0, 44, 16, 64][i]}px` } as CSSProperties}>
              <Wire className="absolute top-4 left-0 hidden h-[calc(32px+var(--drop))] w-4 lg:block" />
              <dt className="text-[22px] font-semibold tracking-[-0.015em]">{t}</dt>
              <dd className="mt-1 max-w-[34ch] text-pretty text-black/75">{d}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

// --- For developers ---

function Developers() {
  const [file, setFile] = useState(0);
  const [, about, code] = FILES[file]!;
  return (
    <section id="developers" className="relative pt-20 pl-8 lg:pt-44 lg:pr-20 lg:pl-0">
      <h2 className={h2}>For developers</h2>
      <p className={lead}>
        A {NAME} app is a React front end, a manifest that declares its data and access rules, and an optional server. You don't write auth, set up a database or configure hosting. Here is how those parts look in Turns.
      </p>

      <div className="mt-8 min-w-0 lg:mt-12">
        <div role="tablist" aria-label="Files" className="flex gap-x-7 overflow-x-auto">
          {FILES.map(([name], i) => (
            <button key={name} role="tab" aria-selected={i === file} onClick={() => setFile(i)} className={`shrink-0 border-b-[3px] pb-2 font-mono text-[15px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1d4ed8] ${i === file ? "border-[#17181b]" : "border-transparent text-black/65 hover:text-black"}`}>{name}</button>
          ))}
        </div>
        <div role="tabpanel">
          <p className="mt-5 max-w-[62ch]">{about}</p>
          <pre className="mt-4 overflow-x-auto bg-[#f5f5f6] px-4 py-4 font-mono text-[13px] lg:py-5 lg:text-[14px] leading-[1.7] sm:px-7 lg:min-h-[430px]">{code}</pre>
        </div>
      </div>

      <h3 className={`${h3} mt-12 lg:mt-16`}>The details</h3>
      <dl className="mt-3 grid gap-x-14 md:grid-cols-2 lg:mt-6 lg:gap-y-7 lg:grid-cols-3">
        {SPECS.map(([t, d]) => (
          <div key={t}><Fold title={t} dt="text-[18px]" dd="text-[16px] lg:mt-0.5">{d}</Fold></div>
        ))}
      </dl>

      <div className="mt-10 grid gap-10 md:grid-cols-2 lg:mt-16 lg:gap-14">
        <div>
          <h3 className={h3}>Limits</h3>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-8 gap-y-2">
            {LIMITS.map(([t, d]) => <div key={t} className="contents"><dt>{t}</dt><dd className="font-semibold">{d}</dd></div>)}
          </dl>
        </div>
        <div>
          <h3 className={h3}>When to use something else</h3>
          <ul className="mt-5 space-y-2">{NOT_FOR.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
      <p className="mt-10 max-w-[64ch] lg:mt-12 text-pretty">
        To move an app elsewhere, take the code and data with you. The React code is yours, and calls to {NAME} are kept in <code className="font-mono text-[0.9em]">src/data.ts</code>, so that's the part you'd replace. <a href="/docs" className={link}>Read the docs</a>
      </p>
      <p className="mt-6 max-w-[64ch] text-pretty">
        The Mac app keeps your apps as folders, so you can use your own editor, with a live preview beside it. <a href="/download/mac" className={link}>Get the Mac app</a>
      </p>
      <Point className="right-2 -bottom-24 max-lg:hidden" />
    </section>
  );
}

// --- Sharing, cost, and the end ---

function SharingAndCost() {
  const costs: [string, string, string][] = [
    [NAME, "$0", "For making apps and for using them."],
    ["ChatGPT, free plan", "$0", "Includes Codex with a lighter model. Good for small apps, with more back and forth."],
    ["ChatGPT Plus or Claude Pro", "About $20 a month", "Stronger models. Better first versions, fewer corrections, and room for larger apps."],
  ];
  return (
    <section className={`${beside} pt-20 lg:pt-52`}>
      <Point className="top-24 left-2 max-lg:hidden" />
      <div className="grid gap-x-20 gap-y-7 lg:grid-cols-[1.25fr_1fr]">
        <div>
          <h2 className={h2}>Sharing an app takes one link.</h2>
          <p className={lead}>
            The people you invite accept, sign in, and have the app on their phone or in a browser. They don't need an AI, and they always get the live version. {NAME} suits apps for yourself, a household, a team or a group of friends, where the exact app you want doesn't exist.
          </p>
        </div>
        <dl className="space-y-5 lg:self-end">
          {ROLES.map(([t, d]) => <div key={t}><dt className="text-[20px] font-semibold">{t}</dt><dd className="text-black/75">{d}</dd></div>)}
        </dl>
      </div>

      <div className="relative mt-8 lg:mt-14 lg:-ml-20 lg:pr-14 lg:pl-20">
        <Point className="top-1/2 left-2 max-lg:hidden" />
        <Point className="top-1/2 right-2 max-lg:hidden" />
        <ShareDemo />
      </div>

      <div id="cost" className="relative pt-20 lg:-ml-20 lg:pt-36 lg:pl-20">
        <Point className="top-16 left-2 max-lg:hidden" />
        <h2 className={h2}>{NAME} costs $0.</h2>
        <p className={lead}>A free AI is enough to make an app. Paid AI plans make better ones with less work, and you pay OpenAI or Anthropic for those directly.</p>
        <dl className="mt-8 grid gap-x-14 gap-y-7 md:grid-cols-3 lg:mt-12">
          {costs.map(([what, price, text]) => (
            <div key={what} className="flex flex-col">
              <dt className="text-[18px] font-semibold">{what}</dt>
              <dd className="mt-1 text-[32px] leading-tight font-semibold tracking-[-0.03em]">{price}</dd>
              <dd className="mt-2 max-w-[34ch] text-pretty text-black/75">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

// --- Where to get it: a stop for each ---

function Downloads() {
  const places: [string, string, string, string][] = [
    ["iPhone", "For using your apps. Full screen, with reminders and the dial.", "Coming soon", "/download/iphone"],
    ["Mac", "For working on the code. Your apps as folders, with a live preview.", "Coming soon", "/download/mac"],
    ["Any browser", "For everything else, on Windows and Android too. Nothing to install.", "Open in the browser", "/signin"],
  ];
  return (
    <section id="download" className={`${beside} pt-20 lg:pt-40`}>
      <h2 className={h2}>Get {NAME}</h2>
      <div className="relative mt-8 lg:mt-14 lg:-ml-20 lg:pt-20 lg:pr-14 lg:pl-20">
        <Point className="top-4 left-2 max-lg:hidden" />
        <Point className="top-4 right-2 max-lg:hidden" />
        <div className="grid gap-x-12 gap-y-9 lg:grid-cols-3">
          {places.map(([where, what, label, to]) => (
            <div key={where} className="relative flex flex-col items-start">
              <span aria-hidden className="absolute -top-[76px] left-0 size-6 rounded-full border-[6px] border-[#17181b] bg-white max-lg:hidden" />
              <h3 className={h3}>{where}</h3>
              <p className="mt-2 mb-5 max-w-[32ch] text-pretty">{what}</p>
              <a href={to} className={`${button} mt-auto`}>{label}</a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function End() {
  return (
    <footer className="relative pb-14 lg:pt-44 lg:pb-16">
      <Point className="top-20 left-2 max-lg:hidden" />
      <div className="relative grid items-center gap-x-16 gap-y-10 lg:grid-cols-[auto_1fr]">
        <div data-end className={`relative ${MARK}`}>
          <Point className="top-2 left-2" />
          <EndMark label={NAME} />
        </div>
        <div>
          <h2 className={h2}>Start with something small.</h2>
          <p className={lead}>A list your household shares, or something you track in a spreadsheet today, makes a good first app.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-4">
            <a href="/start" className={button}>Get an app running</a>
            <a href="/docs" className={link}>Docs</a>
            <a href="/signin" className={link}>Sign in</a>
            <a href="/privacy" className={link}>Privacy</a>
            <a href="/terms" className={link}>Terms</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
