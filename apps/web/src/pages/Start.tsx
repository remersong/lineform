// How making an app works, and how to start, as one page to read (ADR-060). Nothing here is asked or needed first, and nothing is made by looking. The order says what
// we'd suggest: the base every app stands on, changing it by hand, with the Mac app, with an AI, what the AI does, then which AI. /start/paste is its own page.
import { Download, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Account, type App } from "../api";
import { NAME } from "../brand";
import { downloadTemplate } from "../code-transfer";
import { Notice } from "../components";
import { navigate, useSearch } from "../router";
import { Ais, isAi } from "../start/ais";
import { Arrival, useArrivals } from "../start/Arrivals";
import { onPhone } from "../start/device";
import { pickedIdea, projectMessage } from "../start/messages";
import { Paste } from "../start/Paste";
import { CopyButton, primary, secondary, under } from "../start/parts";
import "../start/start.css";
import { Starter, type Use } from "../start/Starter";
import { Talk } from "../start/talk";
import { InTheFolder, TheMacApp, Way } from "../start/ways";
import { still } from "./film";
import { SignIn } from "./Login";

type StartProps = { /** The last part of the address: an AI to open, "mac", or "paste". */ ai?: string; account: Account | null; onSignedIn: () => void; /** Opens the upload window. Only when signed in. */ onUpload?: () => void };

/** /start?app=<id> is about changing that app, so the messages name it. */
function useAsked(account: Account | null) {
  const id = new URLSearchParams(useSearch()).get("app");
  const [app, setApp] = useState<App | null>(null);
  useEffect(() => {
    setApp(null);
    if (id && account) api.app(id).then(setApp, () => {});
  }, [id, account?.id]);
  return app && app.id === id ? app : null;
}

/** People who sign in on the way to connecting an AI do it in another tab. Notice when they come back. */
function useSignedInElsewhere(account: Account | null, onSignedIn: () => void) {
  useEffect(() => {
    if (account) return;
    const back = () => document.visibilityState === "visible" && void api.me().then(onSignedIn, () => {});
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [account, onSignedIn]);
}

const h2 = "max-w-[20ch] text-[clamp(31px,4.3cqi,46px)] leading-[1.06] font-bold tracking-[-0.038em] text-balance";
const lead = "text-[18px] leading-[1.5] text-pretty @4xl:text-[20px]";

const Jump = ({ to, className, children }: { to: string; className: string; children: ReactNode }) => (
  <a href={`#${to}`} className={className} onClick={(e) => (e.preventDefault(), document.getElementById(to)?.scrollIntoView({ behavior: still() ? "auto" : "smooth" }))}>{children}</a>
);

export function Start(props: StartProps) {
  const app = useAsked(props.account);
  useSignedInElsewhere(props.account, props.onSignedIn);
  if (props.ai === "paste") return <Paste account={props.account} app={app} onSignedIn={props.onSignedIn} />;
  return <Page {...props} app={app} />;
}

function Page({ ai, account, onSignedIn, onUpload, app }: StartProps & { app: App | null }) {
  const search = useSearch();
  const idea = pickedIdea();
  const { connected, app: arrived } = useArrivals(!!account);
  const [error, setError] = useState<string | null>(null);
  const uploading = new URLSearchParams(search).has("upload");
  useEffect(() => {
    if (ai === "mac" || ai === "compare" || (app && !isAi(ai))) document.getElementById(ai === "mac" ? "mac" : "ais")?.scrollIntoView();
  }, [app?.id]); // eslint-disable-line -- when the page opens, and once the app is known
  // Upload was pressed before signing in, and now they have.
  useEffect(() => {
    if (uploading && onUpload) (navigate("/start", { replace: true }), onUpload());
  }, [uploading, onUpload]);

  const folder = (main = false) => (
    <button onClick={() => (setError(null), downloadTemplate().catch((e: Error) => setError(e.message)))} className={main ? primary : secondary}><Download aria-hidden className="size-4" /> Download the folder</button>
  );
  return (
    <div className="@container/start mx-auto max-w-[1200px] px-5 pb-24 text-[17px] leading-[1.5] sm:px-9">
      <div className="@container">
        <header className="pt-7 @4xl:pt-11">
          <h1 className="text-[clamp(39px,6.1cqi,68px)] leading-[1] font-bold tracking-[-0.046em] text-balance">Half of your app is already built</h1>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-x-10 gap-y-5 @4xl:mt-5">
            <p className={`${lead} max-w-[58ch]`}>Every app here starts as the small one on the left, and it already works. You, or an AI, change what's on top until it's yours.</p>
            <div className="flex flex-wrap gap-2.5">
              <Jump to="ais" className={primary}>Make one with an AI</Jump>
              <Jump to="hand" className={secondary}>Do it yourself</Jump>
            </div>
          </div>
        </header>

        <Stage />

        <section id="ways" className="scroll-mt-6 pt-24 @4xl:pt-32">
          <h2 className={h2}>Three ways to change it</h2>
          <p className="mt-4 mb-8 flex flex-wrap gap-x-7 gap-y-1.5">
            <span className="flex items-center gap-2.5"><span aria-hidden className="size-4 rounded-full bg-[#e0560b]" /> You do it</span>
            <span className="flex items-center gap-2.5"><span aria-hidden className="size-4 rounded-full ring-[2.5px] ring-ink/25 ring-inset" /> It's done for you</span>
          </p>
          <Way
            id="hand"
            title="By hand"
            about="An app is a folder of files. Download it, change it in any editor, and upload it again. You don't need an account until you upload."
            buttons={<>{folder()}<button onClick={() => (onUpload ? onUpload() : navigate("/start?upload", { replace: true }))} className={secondary}><Upload aria-hidden className="size-4" /> Upload it</button></>}
            who={[{ you: true, by: "You download it" }, { you: true, by: "You edit the files" }, { you: true, by: "You upload it" }]}
          >
            {error && <div className="mt-5"><Notice tone="error">{error}</Notice></div>}
            <InTheFolder />
          </Way>
          <Way
            id="mac"
            title="With our Mac app"
            about="It keeps the folder on your Mac, and sends it back when you press a button. You do the middle, and watch the app change as you save. Claude Code or Codex can do that part too."
            buttons={<a href="/download/mac" className={secondary}>Get the Mac app</a>}
            who={[{ by: "The Mac app" }, { you: true, by: "You edit the files" }, { by: "The Mac app" }]}
          >
            <TheMacApp />
          </Way>
          <Way
            id="with-ai"
            title="With your AI"
            about={`An AI like ChatGPT or Claude connects to ${NAME} and does all three. You say what you want, try what it makes, and say what to change.`}
            buttons={<><Jump to="ais" className={primary}>Pick an AI</Jump><Jump to="talk" className={secondary}>See how it goes</Jump></>}
            ask="Make me a Lineform app for what's in our freezer"
            who={[{ by: "Your AI" }, { by: "Your AI" }, { by: "Your AI" }]}
          />
        </section>

        <section id="talk" className="scroll-mt-6 pt-20 @4xl:pt-28">
          <h2 className={h2}>Your AI and {NAME} talk to each other</h2>
          <p className={`${lead} mt-4 max-w-[60ch]`}>You only see the chat. Here's what {NAME} was doing while Codex made somebody a packing list.</p>
          <Talk />
        </section>

        <section id="ais" className="scroll-mt-6 pt-24 @4xl:pt-32">
          <h2 className={h2}>{app ? `Which AI should change ${app.name}?` : "Which AI should you use?"}</h2>
          {app && <p className={`${lead} mt-4`}>The messages below name it. <button onClick={() => navigate("/start")} className={under}>Make a new app instead</button></p>}
          {!app && idea && <p className={`${lead} mt-4 max-w-[60ch]`}>Your idea is already in the messages below: “{idea}”</p>}
          <div className="mt-6 grid gap-x-12 gap-y-5 @4xl:grid-cols-3 [&_b]:block [&_b]:text-[21px] [&_b]:leading-tight [&_b]:tracking-[-0.02em]">
            <p className="text-pretty"><b className="mb-1">Start with Codex.</b> It comes with ChatGPT, it's free to try, and it makes good apps.</p>
            <p className="text-pretty"><b className="mb-1">Already pay for Claude?</b> Use Claude Code. It looks at the app while it works, so its apps come out best.</p>
            <p className="text-pretty"><b className="mb-1">{onPhone ? "On this phone?" : "Only have a phone?"}</b> Use Claude chat. It's free, and there's nothing to install.</p>
          </div>
          <Ais first={ai} app={app} connected={connected} />
          <p className="mt-4 text-[15px] text-pretty text-muted">How good their apps are is our own opinion, from using them. You can switch at any point, and the new one carries on with the same app.</p>
        </section>

        <Questions />
      </div>
      {arrived && <Arrival app={arrived} />}
      {uploading && !account && <SignInFirst onSignedIn={onSignedIn} />}
    </div>
  );
}

// --- The starter app, running, next to three that were made from it, all standing on what Lineform does for them ---

const OTHERS: [string, string, string][] = [
  ["Freezer", "What's in it, and how old", "freezer"],
  ["Pedalboard", "Settings for every song", "pedalboard"],
  ["Window Seat", "Which side to sit on", "window-seat"],
];
const phone = "h-[290px] overflow-hidden rounded-t-[30px] border-[6px] border-b-0 border-[#16161a] bg-white @4xl:h-[min(34cqi,390px)] @4xl:rounded-t-[38px] @4xl:border-[7px] @4xl:border-b-0 dark:border-[#45454d]";

function Stage() {
  const [use, setUse] = useState<{ u: Use; n: number } | null>(null);
  const kept = use && "kept" in use.u ? use.u.kept : null;
  const everyone = !!use && "everyone" in use.u;
  const parts: [string, ReactNode, boolean][] = [
    ["Sign-in", "It knows who each person is", false],
    ["Memory", kept !== null ? <>It just kept “{kept.length > 32 ? `${kept.slice(0, 30)}…` : kept}”</> : "What people put in is saved", kept !== null],
    ["Sharing", everyone ? "You're on the side everyone sees" : "People can use it together", everyone],
    ["Phones", "It opens with a tap, no app store needed", false],
  ];
  return (
    <section aria-label={`What ${NAME} gives you, and what you add`} className="mt-9 @4xl:mt-10">
      <div className="flex items-end gap-4 @max-4xl:-mx-5 @max-4xl:overflow-x-auto @max-4xl:px-5 @max-4xl:[scrollbar-width:none] @4xl:grid @4xl:grid-cols-[1.34fr_1fr_1fr_1fr] @4xl:gap-[3.4cqi] @4xl:px-[3.4cqi]">
        <figure className="w-[232px] shrink-0 @4xl:w-auto">
          <figcaption className="mb-3 text-center leading-snug"><b className="block">Your start</b><span className="text-[15px] text-muted">It really runs. Try it.</span></figcaption>
          <div className={phone}><Starter onUse={(u) => setUse((was) => ({ u, n: (was?.n ?? 0) + 1 }))} /></div>
        </figure>
        {OTHERS.map(([name, what, file]) => (
          <figure key={file} className="w-[172px] shrink-0 @4xl:w-auto">
            <figcaption className="mb-3 text-center leading-snug"><b className="block">{name}</b><span className="text-[15px] text-muted">{what}</span></figcaption>
            <div className={phone}>{file === "freezer" ? <FreezerClip /> : <img src={`/start/${file}.jpg`} alt={`${name}, an app made on ${NAME}`} className="w-full" />}</div>
          </figure>
        ))}
      </div>
      <div className="relative grid gap-x-10 gap-y-5 rounded-t-[6px] rounded-b-[26px] bg-[#1d4ed8] px-5 py-6 text-white @4xl:grid-cols-[minmax(0,200px)_1fr] @4xl:items-center @4xl:px-9 @4xl:py-7">
        <h2 className="text-[23px] leading-[1.14] font-bold tracking-[-0.025em]">Already there, under every app</h2>
        <ul aria-live="polite" className="grid grid-cols-2 items-start gap-x-6 gap-y-3 @4xl:grid-cols-4">
          {parts.map(([name, what, used]) => (
            <li key={used ? `${name}${use!.n}` : name} className={`-mx-2 rounded-[12px] px-2 py-1.5 text-[15px] leading-[1.35] text-pretty ${used ? "st-used bg-white/15 text-white" : "text-[#d6e0ff]"}`}>
              <b className="block text-[16.5px] text-white">{name}</b>{what}
            </li>
          ))}
        </ul>
      </div>
      <p className={`${lead} mt-7 max-w-[72ch] @4xl:mt-9`}><b className="font-semibold">Everything above the blue is yours to change:</b> what it does, how it looks, what it remembers. The blue is ours to look after, so you never set up a server, a database or a sign-in.</p>
    </section>
  );
}

/** Soup goes in, then ice cream arrives from someone else's phone. Once when it's first seen, and again when pointed at. */
function FreezerClip() {
  const video = useRef<HTMLVideoElement>(null);
  const play = () => {
    const v = video.current!;
    if (!v.paused) return;
    if (v.ended) v.currentTime = 0;
    v.play().catch(() => {}); // refused, as in low power mode: the picture stays
  };
  useEffect(() => {
    if (still()) return;
    let wait = 0;
    const seen = new IntersectionObserver(([e]) => e!.isIntersecting && ((wait = window.setTimeout(play, 1500)), seen.disconnect()), { threshold: 0.6 });
    seen.observe(video.current!);
    return () => (clearTimeout(wait), seen.disconnect());
  }, []);
  return <video ref={video} src="/films/start-freezer.mp4" poster="/start/freezer.jpg" width={480} height={1044} muted playsInline preload="none" onPointerEnter={play} onClick={play} aria-label="Freezer, an app made on Lineform: soup goes in, and ice cream arrives from someone else's phone" className="block h-auto w-full" />;
}

// --- What people ask ---

function Questions() {
  const all: [string, ReactNode][] = [
    ["Do I need to know how to code?", "Not with an AI. It writes the code, and you say what's wrong with what you see. Being particular about what you want helps more than knowing how it's made."],
    ["What does it cost?", `${NAME} is free. Some AIs cost money, and that goes to the company that makes them. If you stop paying, your app keeps running. You only need the AI to change it.`],
    ["Who can see my app?", "Only you, until you make it live and invite someone. Inside it, each thing can be private to one person or shared, and the app's page says which."],
    ["How do other people get it?", "You send them a link. They sign in, and it opens in the browser on a phone or a computer."],
    ["What if a change goes wrong?", "Every version is kept. A new one is a draft that only you see until you make it live, and you can always go back to an old one."],
    ["I already have a project", <>Open it in the AI you use for code, and send this. It makes an app from it in a new folder, and leaves your project as it is.<span className="mt-3 block"><CopyButton text={projectMessage}>Copy the message</CopyButton></span></>],
    ["What is it built with?", <>React, TypeScript and Tailwind, with a database, and a server if you want one. You can import npm packages. <a href="/developers" className={under}>The details for developers</a></>],
    ["What is it not for?", "Public websites, shops, or apps that have to be in the App Store. It's for apps that you and people you know use."],
  ];
  return (
    <section id="questions" className="scroll-mt-6 pt-24 @4xl:pt-32">
      <h2 className={h2}>Good to know</h2>
      <dl className="mt-8 grid gap-x-16 gap-y-8 @4xl:grid-cols-2">
        {all.map(([q, a]) => (
          <div key={q}>
            <dt className="text-[19px] leading-snug font-bold tracking-[-0.015em]">{q}</dt>
            <dd className="mt-1 max-w-[56ch] text-pretty">{a}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-12 border-t border-line pt-6"><a href="/support" className={under}>Ask us something</a>, or <a href="/docs" className={under}>read the docs</a>.</p>
    </section>
  );
}

/** Uploading needs an account. Signing in comes back to this address, and then the upload window opens. */
function SignInFirst({ onSignedIn }: { onSignedIn: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => box.current?.showModal(), []);
  const close = () => navigate("/start", { replace: true });
  return (
    <dialog ref={box} onClose={close} onClick={(e) => e.target === box.current && box.current?.close()} className="m-auto w-[min(400px,92vw)] rounded-[22px] bg-menu text-ink shadow-2xl backdrop:bg-black/40">
      <div className="p-6">
        <h2 className="text-[21px] font-bold tracking-tight">Sign in to upload</h2>
        <p className="mt-1.5 mb-6 text-pretty text-muted">So there's somewhere to keep your app. Only you can see it.</p>
        <SignIn onSignedIn={onSignedIn} />
        <button onClick={() => box.current?.close()} className={`mt-5 text-[15px] ${under}`}>Not now</button>
      </div>
    </dialog>
  );
}
