// The demo: recordings of the real thing, large, one after another down the page. While the dial is on screen the whole page takes
// the color of the app it's on.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NAME } from "../brand";
import { Film, phoneFrame, windowFrame } from "./film";
import { button, focus, h3, Header, link, page } from "./landing-parts";

const PHONE: [number, number] = [720, 1566];
const WIDE: [number, number] = [1600, 1000];
const wrap = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";
const title = "text-[clamp(36px,5vw,68px)] leading-[1.02] font-semibold tracking-[-0.045em] text-balance";
const text = "mt-4 max-w-[44ch] text-[18px] leading-[1.5] text-pretty lg:text-[20px]";

export default function Demo() {
  const [wash, setWash] = useState<{ bg: string; ink: string } | null>(null);
  return (
    <div data-wash={wash ? (wash.ink === "#ffffff" ? "light" : "dark") : undefined} className={`${page} transition-[background-color,color] duration-700 motion-reduce:transition-none`} style={wash ? { backgroundColor: wash.bg, color: wash.ink } : undefined}>
      <Header />
      {/* Has the color too: Chrome doesn't always repaint the background of what scrolls. */}
      <main className="bg-inherit">
        <Opening />
        <Dial onWash={setWash} />
        <Together />
        <Yours />
        <Changing />
        <Start />
      </main>
    </div>
  );
}

/** The header of the iPhone app, with the website and the phone coming out of it. */
function Opening() {
  return (
    <section className="overflow-x-clip pb-10 lg:pb-16">
      <div className="bg-[linear-gradient(68deg,#cf3f17_30%,#e8651a_66%,#f9a51e)] text-white">
        <div className={`${wrap} grid gap-x-12 gap-y-10 pt-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:items-end lg:pt-16`}>
          <div className="lg:pb-20">
            <h1 className="text-[clamp(52px,6.2vw,84px)] leading-[0.94] font-semibold tracking-[-0.055em]">See it working</h1>
            <p className="mt-6 text-[19px] leading-[1.45] text-pretty max-lg:max-w-[32ch] lg:max-w-[310px] lg:text-[20px]">These are recordings of the real {NAME}. The website and the Mac app are here now, and the iPhone app is coming soon.</p>
          </div>
          <div className="relative -mb-10 max-lg:ml-[14%] lg:-mb-24">
            <Film name="web-apps" size={WIDE} label="The library on the website, and opening Pedalboard from it" className={`${windowFrame} w-[calc(100%+60px)] lg:w-[calc(100%+max(120px,(100vw-1200px)/2+60px))]`} />
            <Film name="ios-apps" size={PHONE} label="Three apps in the iPhone app, one after another: Pedalboard, Window Seat and Et Tu" className={`${phoneFrame} !absolute -bottom-6 -left-[16%] w-[32%] lg:-bottom-9 lg:-left-[5%] lg:w-[29%]`} />
          </div>
        </div>
      </div>
      <div className="h-16 lg:h-28" />
    </section>
  );
}

const APPS: { name: string; from: number; bg: string; ink: string }[] = [
  // The recording begins and ends on Good Dog.
  { name: "Good Dog", from: 0, bg: "#e5262b", ink: "#ffffff" },
  { name: "Pedalboard", from: 4.2, bg: "#ffcb1f", ink: "#17181b" },
  { name: "Window Seat", from: 8.9, bg: "#bfe2f1", ink: "#17181b" },
  { name: "Marquee", from: 13.5, bg: "#17151c", ink: "#ffffff" },
  { name: "Et Tu", from: 18.2, bg: "#d3e99b", ink: "#17301b" },
  { name: "Good Dog", from: 23.3, bg: "#e5262b", ink: "#ffffff" },
];

/** Where it starts the first time: in Pedalboard. */
const START = 4.8;

function Dial({ onWash }: { onWash: (wash: { bg: string; ink: string } | null) => void }) {
  const section = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState(START);
  const [here, setHere] = useState(false);
  const app = APPS.filter((a) => at >= a.from).at(-1)!;
  useEffect(() => {
    // Here while it covers the middle of the window.
    const seen = new IntersectionObserver(([e]) => setHere(e!.isIntersecting), { rootMargin: "-50% 0px -50% 0px" });
    seen.observe(section.current!);
    return () => seen.disconnect();
  }, []);
  useEffect(() => onWash(here ? app : null), [here, app, onWash]);
  return (
    <section ref={section} className={`${wrap} grid items-center gap-x-16 gap-y-10 py-16 lg:min-h-[calc(100svh-68px)] lg:grid-cols-[1fr_auto] lg:py-10`}>
      <div>
        <h2 className={h3}>Hold the icon in the corner, and slide to another app</h2>
        <ul className="mt-6 lg:mt-10">
          {APPS.slice(1).map((a) => (
            <li key={a.name}>
              <button
                aria-label={`Show ${a.name}`}
                onClick={() => {
                  video.current!.currentTime = a.from + 0.4;
                  setAt(a.from + 0.4);
                  video.current!.play().catch(() => {});
                }}
                className={`text-left text-[clamp(46px,7.4vw,104px)] leading-[1.04] font-semibold tracking-[-0.055em] transition-opacity duration-300 hover:opacity-70 ${app.name === a.name ? "!opacity-100" : "opacity-25"} ${focus}`}
              >
                {a.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Film name="ios-dial" size={PHONE} start={START} poster="ios-apps" video={video} onTime={setAt} label="Using the dial to go between Pedalboard, Window Seat, Marquee, Et Tu and Good Dog" className={`${phoneFrame} mx-auto w-[min(74vw,300px)] lg:w-[min(370px,calc((100svh-150px)*.46))]`} />
    </section>
  );
}

function Together() {
  return (
    <section className={`${wrap} pt-24 lg:pt-44`}>
      <h2 className={title}>Give someone an app, <br className="max-sm:hidden" />then use it together</h2>
      <p className={text}>It arrives wrapped. They pull the ribbon, and it's in their library. From then on, what one person does shows up for the other.</p>
      <Film name="ios-share" size={[1232, 1202]} label="Two iPhones side by side. On the second, someone unwraps Freezer. When either takes something out, it's gone from both" className="mx-auto mt-10 max-w-[760px] lg:mt-16" />
    </section>
  );
}

const Item = ({ name, label, heading, children }: { name: string; label: string; heading: string; children: ReactNode }) => (
  <div className="max-sm:mx-auto max-sm:max-w-[300px]">
    <Film name={name} size={PHONE} label={label} className={phoneFrame} />
    <h3 className="mt-5 text-[22px] font-semibold tracking-[-0.02em]">{heading}</h3>
    <p className="mt-1 text-[17px] text-pretty">{children}</p>
  </div>
);

function Yours() {
  return (
    <section className={`${wrap} pt-24 lg:pt-44`}>
      <h2 className={title}>Set it up your way</h2>
      <div className="mt-9 grid gap-x-10 gap-y-14 sm:grid-cols-3 lg:mt-14 lg:gap-x-20">
        <Item name="ios-fav" label="Choosing which apps are on the dial" heading="Pick your favorites">They're the ones on the dial, in the order you like.</Item>
        <Item name="ios-icon" label="Changing an app's icon, background and pattern" heading="Draw the icons">Use a symbol, letters or a drawing of your own.</Item>
        <Item name="ios-ideas" label="Writing down an idea for an app" heading="Keep a list of ideas">For the next app you wish you had.</Item>
      </div>
    </section>
  );
}

function Changing() {
  return (
    <section className={`${wrap} pt-24 lg:pt-44`}>
      <h2 className={title}>Change anything</h2>
      <p className={text}>The code is yours. Ask your AI for a change, or open the code and make it yourself, with the app running beside it.</p>
      <Film name="web-editor" size={WIDE} label="Changing a color in the code editor, with the app beside it" className={`${windowFrame} mt-9 lg:mt-14`} />
      <div className="mt-14 grid gap-x-12 gap-y-14 lg:mt-20 lg:grid-cols-2">
        <div>
          <Film name="web-versions" size={WIDE} label="Trying a new version with test data, then making it live" className={windowFrame} />
          <h3 className={`${h3} mt-6`}>Try it before anyone else</h3>
          <p className="mt-1 max-w-[46ch] text-[17px] text-pretty">A new version opens with test data. Everyone gets it when you say so, and you can always go back.</p>
        </div>
        <div>
          <Film name="mac" size={WIDE} label="The Mac app, with a preview that changes as a file is saved" className={windowFrame} />
          <h3 className={`${h3} mt-6`}>Use your own editor</h3>
          <p className="mt-1 max-w-[46ch] text-[17px] text-pretty">The Mac app keeps each app in a folder. Save a file, and the preview changes.</p>
        </div>
      </div>
    </section>
  );
}

function Start() {
  return (
    <section className={`${wrap} grid items-center gap-x-16 gap-y-10 pt-24 pb-24 lg:grid-cols-[4fr_7fr] lg:pt-44 lg:pb-36`}>
      <div>
        <h2 className={title}>Make your first one</h2>
        <p className={text}>Say what you want, and an AI makes it. This is Codex making a packing list, with the waiting sped up. {NAME} costs $0.</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
          <a href="/start" className={button}>Get an app running</a>
          <a href="/landing" className={link}>What {NAME} does</a>
        </div>
      </div>
      <Film name="codex-packing" size={[1280, 820]} label="Asking Codex for a packing list app, and the app opening" className={windowFrame} />
    </section>
  );
}
