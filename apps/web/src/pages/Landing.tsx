// The landing page: what people who aren't signed in see at / (see App.tsx). The iPhone app isn't out, and it says so.
// Everything shown running is a recording of the real thing (film.tsx). Nothing is redrawn.
// One white page with one line running through it (landing-line.tsx): out of the headline, into an app, through what
// happens to the app, and into the logo. Lineform isn't an app builder, so the page starts where the AI stops.
import { Play } from "lucide-react";
import { useEffect, type CSSProperties } from "react";
import { NAME } from "../brand";
import { Film, phoneFrame, useMoments, windowFrame } from "./film";
import { FEATURES, OWNED, ROLES } from "./landing-content";
import { EndMark, LinePage, MARK, PhoneLine, Point, Wire } from "./landing-line";
import { button, focus, Fold, h2, h3, Header, lead, link, page } from "./landing-parts";

/** The iPhone recordings. */
const PHONE: [number, number] = [720, 1566];
/** Sections with the line down their left side. */
const beside = "relative pl-8 lg:pl-20";

export default function Landing() {
  // The page loads after the browser has looked for the part of it in the address.
  useEffect(() => void (location.hash && document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" })), []);
  return (
    <LinePage header={<Header />} className={`${page} scroll-smooth motion-reduce:scroll-auto`}>
      <div className="relative mx-auto w-full max-w-[1200px] px-5 sm:px-8">
        <div className="relative max-lg:pb-24">
          <PhoneLine className="top-9 bottom-0 left-0" />
          <Hero />
          <RealApps />
          <WhoDoesWhat />
          <Making />
          <Sharing />
          <OnYourPhone />
          <EveryApp />
          <Own />
          <Cost />
          <Downloads />
        </div>
        <End />
      </div>
    </LinePage>
  );
}

function Hero() {
  return (
    <section id="top" className="relative">
      <div className="relative pl-8 lg:pl-0">
        <h1 className="pt-7 text-[clamp(42px,7vw,92px)] max-sm:text-[10.6vw] leading-[0.98] font-semibold tracking-[-0.05em] lg:pt-10">
          Making an app <br className="sm:hidden" />
          is easy now. <br />
          Give it a place <br className="sm:hidden" />
          to live.
          <span className="relative hidden lg:inline"><Point className="top-[0.72em] left-[0.42em]" /></span>
        </h1>
        <Demo />
      </div>
    </section>
  );
}

// --- What Lineform does for one app: each line runs into the phone, and is colored while the recording shows it ---

/** What it does, what's happening, when that starts in the recording, and the line's color. */
const JOBS: [string, string, number, string][] = [
  ["Puts it on your phone", "This is Freezer, an app for one household. It opens full screen, like any other app.", 0, "#fdc20c"],
  ["Saves what goes in", "You put soup in. It's still there tomorrow, on every phone and computer you use.", 3.9, "#f3863c"],
  ["Shares it with your people", "Lola put ice cream in on her phone. It drops onto the shelf on yours.", 12.4, "#e93e3a"],
];

function Demo() {
  const { video, showing, onTime, show } = useMoments(JOBS.map((j) => j[2]));
  return (
    <div className="mt-7 grid grid-cols-1 gap-y-8 lg:mt-14 lg:grid-cols-[1fr_1.3fr_290px]">
      <div className="lg:pr-14">
        <p className="max-w-[36ch] text-[18px] lg:text-[20px] leading-[1.5] text-pretty">
          Make one with any AI, or write it yourself. {NAME} puts it on your phone, saves its data, signs in the people you share it with, and keeps every version. It costs $0.
        </p>
        <a href="/start" className={`${button} mt-7`}>Get an app running</a>
        <a href="/demo" className={`mt-5 flex w-fit items-center gap-2 text-[17px] ${link}`}><Play aria-hidden className="size-4 fill-current" /> Watch the demo</a>
      </div>

      <ul className="max-lg:order-3 max-lg:max-w-[340px] lg:pt-16">
        {JOBS.map(([label, what, , color], i) => (
          <li key={label}>
            <button aria-label={`Show: ${label}`} onClick={() => show(i)} className={`group block w-full py-3 text-left lg:min-h-[132px] lg:py-0 ${focus}`}>
              <span className={`flex items-center gap-4 text-[20px] font-semibold tracking-[-0.015em] transition-opacity duration-300 group-hover:opacity-100 lg:text-[22px] ${showing === i ? "" : "opacity-65"}`}>
                <span className="shrink-0">{label}</span>
                {/* On wide screens, the line into the phone's edge. */}
                <span className="relative hidden h-4 min-w-8 flex-1 overflow-hidden rounded-l-full bg-[#ecedef] lg:block">
                  <span className={`absolute inset-0 origin-left rounded-l-full transition-transform duration-700 ease-out motion-reduce:transition-none ${showing === i ? "" : "scale-x-0"}`} style={{ background: color }} />
                </span>
              </span>
              <span className={`mt-1 block max-w-[36ch] text-[17px] text-pretty transition-opacity duration-300 group-hover:opacity-100 ${showing === i ? "" : "opacity-65"}`}>{what}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="relative w-[290px] max-w-full max-lg:order-2">
        <Point across className="top-0 left-1/2 max-lg:hidden" />
        <Film name="ios-freezer" size={PHONE} video={video} onTime={onTime} label="The iPhone app: opening Freezer, putting soup in, and ice cream arriving from someone else's phone" className={phoneFrame} />
        <Point className="top-full left-1/2 max-lg:hidden" />
      </div>
      <p className="order-last text-[16px] text-pretty text-black/70 lg:col-span-2 lg:-mt-14 lg:max-w-[60ch] lg:self-end">Recorded in the iPhone app, which is coming soon. The same apps already open in any browser.</p>
    </div>
  );
}

// --- Real apps: one recording of three of them. The line runs out of the first phone and into this one ---

/** Each app, what it's for, and when it opens in the recording. */
const APPS: [string, string, number][] = [
  ["Pedalboard", "Where every knob goes, for each song. For one guitarist.", 0],
  ["Window Seat", "Which side of the plane gets the sunset. For one person with a flight to catch.", 4.7],
  ["Et Tu", "Where to get a good Caesar wrap nearby. For a few friends who care a lot.", 7.95],
];

function RealApps() {
  const { video, showing, onTime, show } = useMoments(APPS.map((a) => a[2]));
  return (
    <section className={`${beside} pt-20 lg:pt-32 lg:pl-0`}>
      <div className="grid grid-cols-1 items-center gap-x-20 gap-y-9 lg:grid-cols-[1fr_290px]">
        <div>
          <h2 className={h2}>An app can be this small.</h2>
          <p className={lead}>The app you want is often too particular for anyone to sell. These were each made for a handful of people, and they run on {NAME}.</p>
          <ul className="mt-7 lg:mt-10">
            {APPS.map(([name, what], i) => (
              <li key={name}>
                <button
                  aria-label={`Show ${name}`}
                  onClick={() => show(i)}
                  className={`block w-full py-2.5 text-left transition-opacity duration-300 hover:opacity-100 lg:py-3 ${showing === i ? "" : "opacity-65"} ${focus}`}
                >
                  <span className="block text-[clamp(28px,3.4vw,44px)] leading-tight font-semibold tracking-[-0.035em]">{name}</span>
                  <span className="block max-w-[44ch] text-[17px] text-pretty lg:text-[18px]">{what}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative w-[290px] max-w-full">
          <Point className="top-0 left-1/2 max-lg:hidden" />
          <Film name="ios-apps" size={PHONE} video={video} onTime={onTime} label="Three apps in the iPhone app, one after another: Pedalboard, Window Seat and Et Tu" className={phoneFrame} />
          <Point className="top-full left-1/2 max-lg:hidden" />
        </div>
      </div>
    </section>
  );
}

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
    <section className="relative pt-20 lg:pt-44">
      {/* Across above the heading, then down past its right side. */}
      <Point className="top-20 left-1/2 max-lg:hidden" />
      <div className="pl-8 lg:max-w-[46%] lg:pl-0">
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

/** Each step of a change, and when it starts in the recording. */
const STEPS: [string, string, number][] = [
  ["Your AI makes a draft", "Here, labels that say how long each thing has been in there. Only you can see it.", 0],
  ["You try it", "It opens with test data, so nothing you do changes what's really in the freezer.", 2.9],
  ["Everyone gets it", "Nobody installs an update. If you change your mind, going back is one button.", 7.8],
];

function Making() {
  const { video, showing, onTime, show } = useMoments(STEPS.map((x) => x[2]));
  return (
    <section id="making" className={`${beside} pt-20 lg:pt-44`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <h2 className={h2}>Ask for it. <span className="whitespace-nowrap">Try it.</span> <span className="whitespace-nowrap">Make it live.</span></h2>
      <p className={lead}>
        Every change your AI makes is saved here as a new version. You try it first, and everyone else stays where they are until you say so.
      </p>
      <div className="relative mt-8 lg:mt-14 lg:-ml-20 lg:pr-14 lg:pl-20">
        <Point className="top-1/2 left-2 max-lg:hidden" />
        <Point className="top-1/2 right-2 max-lg:hidden" />
        <Film name="web-versions" size={[1600, 1000]} video={video} onTime={onTime} label="The website: Freezer says version 2 is ready. Trying it shows how long each thing has been in there, and then it's made live" className={windowFrame} />
      </div>
      <ol className="mt-6 grid gap-x-10 gap-y-2 md:grid-cols-3 lg:mt-8 lg:pr-14">
        {STEPS.map(([step, what], i) => (
          <li key={step}>
            <button aria-label={`Show: ${step}`} onClick={() => show(i)} className={`block w-full py-2 text-left transition-opacity duration-300 hover:opacity-100 ${showing === i ? "" : "opacity-65"} ${focus}`}>
              <span className="block text-[20px] font-semibold tracking-[-0.015em]">{step}</span>
              <span className="mt-1 block max-w-[38ch] text-[17px] text-pretty">{what}</span>
            </button>
          </li>
        ))}
      </ol>
      <p className="mt-8 max-w-[60ch] text-[17px] lg:mt-12 lg:text-[19px] text-pretty lg:pr-14">
        It works with Codex, Claude Code, Claude chat, or any chatbot if you copy and paste. <a href="/start" className={link}>Pick your AI</a>
      </p>
    </section>
  );
}

// --- Sharing ---

function Sharing() {
  return (
    <section className={`${beside} pt-20 lg:pt-48`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <h2 className={h2}>Sharing an app takes one link.</h2>
      <p className={lead}>
        The people you invite accept, sign in, and have the app on their phone or in a browser. They don't need an AI, and they always get the live version. When one of them changes something, everyone's screen updates.
      </p>
      <div className="relative mt-8 lg:mt-14 lg:-ml-20 lg:pr-14 lg:pl-20">
        <Point className="top-1/2 left-2 max-lg:hidden" />
        <Point className="top-1/2 right-2 max-lg:hidden" />
        {/* Two phones, joined by the line. */}
        <div className="relative mx-auto max-w-[620px]">
          <Film name="ios-share" size={[1232, 1202]} label="Two iPhones side by side. On the second, someone unwraps Freezer. When either takes something out, it's gone from both" />
          <span aria-hidden className="absolute top-1/2 left-[46.1%] h-2.5 w-[7.8%] -translate-y-1/2 bg-[#ec4a3a] lg:h-4" />
        </div>
      </div>
      <dl className="mt-9 grid gap-x-12 gap-y-5 md:grid-cols-3 lg:mt-12 lg:pr-14">
        {ROLES.map(([t, d]) => <div key={t}><dt className="text-[20px] font-semibold">{t}</dt><dd className="text-black/75">{d}</dd></div>)}
      </dl>
    </section>
  );
}

// --- The iPhone app ---

function OnYourPhone() {
  return (
    <section className={`${beside} pt-20 lg:pt-48`}>
      <Point className="top-20 left-2 max-lg:hidden" />
      <div className="grid grid-cols-1 items-center gap-x-20 gap-y-9 lg:grid-cols-[1fr_290px] lg:pr-14">
        <div>
          <h2 className={h2}>One place for all of them</h2>
          <p className={lead}>
            Your apps, and the ones people share with you, open in any browser, on your phone or computer. Soon they'll have a home of their own: the {NAME} app for iPhone. Hold the icon in an app's corner, and slide to the next one.
          </p>
          <a href="/download/iphone" className={`${button} mt-7`}>iPhone app, coming soon</a>
        </div>
        <Film name="ios-hub" size={PHONE} label="The library on an iPhone, then going from Freezer to Pedalboard to Window Seat with the dial" className={`${phoneFrame} w-[290px] max-w-full`} />
      </div>
      <div className="mt-14 lg:mt-24 lg:pr-14">
        <Film name="web-apps" size={[1600, 1000]} label="The library in a browser, and opening Pedalboard from it" className={windowFrame} />
        <p className="mt-4 text-[16px] text-black/70">The same apps in a browser. This part is here now.</p>
      </div>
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

// --- Cost, and the end ---

function Cost() {
  const costs: [string, string, string][] = [
    [NAME, "$0", "For making apps and for using them."],
    ["ChatGPT, free plan", "$0", "Includes Codex with a lighter model. Good for small apps, with more back and forth."],
    ["ChatGPT Plus or Claude Pro", "About $20 a month", "Stronger models. Better first versions, fewer corrections, and room for larger apps."],
  ];
  return (
    <section id="cost" className={`${beside} pt-20 lg:pt-44`}>
      <Point className="top-20 left-2 max-lg:hidden" />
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
      <p className="mt-10 max-w-[60ch] text-pretty lg:mt-14">Writing the code yourself? An app is React, a manifest and an optional server, and you can take all of it with you. <a href="/developers" className={link}>What's in an app, for developers</a></p>
    </section>
  );
}

// --- Where to get it: a stop for each ---

function Downloads() {
  const places: [string, string, string, string][] = [
    ["iPhone", "For using your apps. Full screen, with reminders and the dial.", "Coming soon", "/download/iphone"],
    ["Mac", "For working on the code. Your apps as folders, with a live preview.", "Get the Mac app", "/download/mac"],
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
          <p className={lead}>Whose turn it is, what's in the freezer, or something you track in a spreadsheet today makes a good first app.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-4">
            <a href="/start" className={button}>Get an app running</a>
            <a href="/demo" className={link}>Demo</a>
            <a href="/docs" className={link}>Docs</a>
            <a href="/developers" className={link}>Developers</a>
            <a href="/signin" className={link}>Sign in</a>
            <a href="/privacy" className={link}>Privacy</a>
            <a href="/terms" className={link}>Terms</a>
            <a href="/support" className={link}>Support</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
