// The first page of the walkthrough: what you want, which AI you have, and then one way to make it. Comparing every AI comes only when
// someone asks for it (/start/compare): it was the first thing people met, before they'd said what they wanted.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NAME } from "../brand";
import { Link } from "../router";
import { CopyButton, primary, secondary } from "./parts";
import type { PathId, Saved } from "./progress";
import { Film } from "../pages/film";
import { add, CLAUDE_PRICE, Idea, onMac, onPhone } from "./steps";

type Have = "chatgpt" | "claude-paid" | "claude-free" | "grok" | "other" | "none" | "code";
const HAVE: { id: Have; name: string; note?: string }[] = [
  { id: "chatgpt", name: "ChatGPT", note: "Free or paid" },
  { id: "claude-paid", name: "Claude, and I pay for it" },
  { id: "claude-free", name: "Claude, the free one" },
  { id: "grok", name: "Grok, and I pay for it" },
  { id: "other", name: "A different one", note: "Gemini, Copilot and so on" },
  { id: "none", name: "None, or I'm not sure" },
  { id: "code", name: "I'd rather work on the code", note: "In your own editor, with or without an AI" },
];

type Way = { path: PathId; title: string; why: string; cost: string; happens: string[] };
const LAST = "Try your app, ask for changes, and put it on your phone.";
const WAYS: Record<PathId, Way> = {
  codex: {
    path: "codex",
    title: "Use Codex, which comes with ChatGPT",
    why: "It's the part of ChatGPT that can build things. A normal ChatGPT chat can't.",
    cost: "Free to try, with a ChatGPT account. The free plan has a limit on use.",
    happens: ["Get the ChatGPT app for your computer, if you don't have it.", `Connect it to ${NAME}. You do this once.`, "Send it your idea. We write the message for you.", LAST],
  },
  "claude-code": {
    path: "claude-code",
    title: "Use Claude Code, which comes with your plan",
    why: "It's the part of Claude that builds things. It looks at the app while it works, so it makes the best ones.",
    cost: `Nothing more than the Claude plan you have (Pro is ${CLAUDE_PRICE}).`,
    happens: ["Get the Claude app for your computer, if you don't have it.", "Send it your idea. We write the message for you.", `Say yes when it asks to use ${NAME}, and sign in.`, LAST],
  },
  mcp: {
    path: "mcp",
    title: "Use a normal Claude chat",
    why: "There's nothing to install. It's best for small apps, because Claude can't see the app it's making.",
    cost: "Free, with any Claude account.",
    happens: [`Add ${NAME} to Claude. You do this once.`, "Send it your idea. We write the message for you.", "Keep a page open while your app is built.", LAST],
  },
  mac: {
    path: "mac",
    title: `Use ${NAME} for Mac`,
    why: "Your app is a folder of React and TypeScript. Open it in the editor you already use, or in Claude Code or Codex, and the app changes beside it each time a file is saved.",
    cost: "Free. An AI is separate, and you can do without one.",
    happens: [`Get ${NAME} for Mac. You do this once.`, "Make the app. It puts a folder on your Mac that already runs.", "Change the files, and watch the app change.", "Push it as a version, try it, and make it live."],
  },
  grok: {
    path: "grok",
    title: "Use Grok",
    why: "It has a computer of its own to work on, so there's nothing to install. We haven't tried many apps with it yet.",
    cost: "Needs a paid Grok plan.",
    happens: ["Send it your idea. We write the message for you.", "Open the link it sends you, and sign in.", "Wait while it works. It sends you a link to your app.", LAST],
  },
  paste: {
    path: "paste",
    title: "Copy and paste with your chatbot",
    why: "It works with any of them. You carry the code across yourself, so it's best for very small apps.",
    cost: "Free.",
    happens: ["Copy a message we write, and send it to your chatbot.", "Copy what it answers, and paste it here.", "If something doesn't work, we write the next message too.", LAST],
  },
};

/** One way for each answer, and at most one other to fall back on. `later` needs a computer, and they're on a phone. */
function wayFor(have: Have): { way: Way; later?: boolean; other?: { path: PathId; text: string } } {
  if (have === "code") return onMac ? { way: WAYS.mac } : { way: WAYS.mac, later: true, other: { path: onPhone ? "paste" : "claude-code", text: onPhone ? "Do it on this phone, by copy and paste" : "I don't have a Mac: use Claude Code in a folder instead" } };
  if (have === "chatgpt" || (have === "none" && !onPhone))
    return onPhone ? { way: WAYS.codex, later: true, other: { path: "paste", text: "Do it on this phone, by copy and paste" } } : { way: WAYS.codex, other: { path: "paste", text: "I can't install anything on this computer" } };
  if (have === "claude-paid") return onPhone ? { way: WAYS["claude-code"], later: true, other: { path: "mcp", text: "Do it on this phone, in a Claude chat" } } : { way: WAYS["claude-code"], other: { path: "mcp", text: "I can't install anything on this computer" } };
  if (have === "claude-free" || have === "none") return { way: WAYS.mcp, other: onPhone ? undefined : { path: "codex", text: "I'd install something to get a better app" } };
  if (have === "grok") return { way: WAYS.grok, other: { path: "paste", text: "My Grok is the free one" } };
  return { way: WAYS.paste, other: onPhone ? undefined : { path: "codex", text: "I'd use ChatGPT to get a better app" } };
}

const MacFilm = ({ className = "" }: { className?: string }) => <Film name="mac" size={[1600, 1000]} label={`${NAME} for Mac: the app changes in the preview as its files are saved`} className={`rounded-[14px] ring-1 ring-line ${className}`} />;

const heading = "text-[32px] leading-tight font-extrabold tracking-[-0.03em] text-balance outline-none";

export function Begin({ saved, update, name }: { saved: Saved; update: (p: Partial<Saved>) => void; name?: string }) {
  const [at, setAt] = useState<"idea" | "ai" | "way">("idea");
  const [have, setHave] = useState<Have | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // Each question replaces the last one: start at its top, and read it out.
  useEffect(() => {
    if (first.current) return void (first.current = false);
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: "center" });
  }, [at]);
  const back = (to: "idea" | "ai") => (
    <button onClick={() => setAt(to)} className="mb-3 -ml-1 inline-flex items-center gap-0.5 text-[15px] font-semibold text-muted hover:text-ink">
      <ChevronLeft className="size-4" /> Back
    </button>
  );
  const titled = (text: ReactNode) => <h1 ref={title} tabIndex={-1} className={heading}>{text}</h1>;

  if (at === "idea")
    return (
      <>
        {titled(saved.existing ? `What should change in ${name ?? "your app"}?` : "What do you want to make?")}
        <p className="mt-2 mb-5 max-w-[560px] text-[16px] text-muted">
          {saved.existing ? "Say it in your own words." : `Say it in your own words. An AI writes the app, and ${NAME} runs it, so you and the people you pick can open it on your phones. You don't write any code.`}
        </p>
        <Idea saved={saved} update={update} existing={saved.existing} />
        {!saved.existing && (
          <div className="mt-5 text-[15px]">
            <p className="font-semibold">It comes out better if you say:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
              <li>Who uses it: just you, or which other people.</li>
              <li>What they add, and what they look at most.</li>
              <li>What should happen by itself, like a reminder.</li>
            </ul>
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
          <button disabled={!saved.idea.trim()} onClick={() => (update({ done: add(saved.done, "idea") }), setAt("ai"))} className={primary}>Next</button>
          {!saved.idea.trim() && <button onClick={() => setAt("ai")} className="text-[14.5px] font-semibold text-muted hover:text-ink">I'll decide that later</button>}
        </div>
      </>
    );

  if (at === "ai" || !have)
    return (
      <>
        {back("idea")}
        {titled("Which AI do you have?")}
        <p className="mt-2 mb-5 max-w-[560px] text-[16px] text-muted">It does the writing. If you have a few, pick the one you pay for.</p>
        <ul className="border-t border-line">
          {HAVE.map((h) => (
            <li key={h.id} className="border-b border-line">
              <button onClick={() => (setHave(h.id), setAt("way"))} className="flex w-full items-center gap-3 py-4 text-left transition hover:bg-ink/[0.03]">
                <span className="flex-1 text-[18px] leading-snug font-bold">{h.name}{h.note && <span className="ml-2.5 text-[15px] font-normal text-muted">{h.note}</span>}</span>
                <ChevronRight className="size-5 text-muted" />
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[14.5px] text-muted">You only need it to make or change an app. Your app keeps running without it. <Link to="/start/compare" className="font-semibold text-ink underline underline-offset-3">Compare them all</Link></p>
      </>
    );

  const { way, later, other } = wayFor(have);
  // After the #, so what they typed isn't sent to our server when the link is opened.
  const link = `${location.origin}/start/${way.path}${saved.existing && saved.appId ? `?app=${saved.appId}` : ""}${saved.idea.trim() ? `#idea=${encodeURIComponent(saved.idea.trim())}` : ""}`;
  return (
    <>
      {back("ai")}
      {titled(way.title)}
      <p className="mt-2 max-w-[560px] text-[16px] text-muted">{way.why}</p>
      <p className="mt-3 text-[16px]"><b>What it costs:</b> {way.cost}</p>
      <h2 className="mt-7 text-[18px] font-bold">What happens</h2>
      <ol className="mt-2 border-t border-line">
        {way.happens.map((h, i) => (
          <li key={h} className="grid grid-cols-[30px_1fr] border-b border-line py-3 text-[16px] leading-snug"><span className="font-extrabold text-brand dark:text-blue-400">{i + 1}</span>{h}</li>
        ))}
      </ol>
      {later ? (
        <div className="mt-6">
          <p className="mb-3 text-[16px]"><b>This one needs a {way.path === "mac" ? "Mac" : "computer"}.</b> Send yourself the link and open it there. {saved.idea.trim() && "Your idea comes with it."}</p>
          <div className="flex flex-wrap gap-2">
            {"share" in navigator && <button onClick={() => void navigator.share({ title: `Make an app with ${NAME}`, url: link }).catch(() => {})} className={primary}>Send the link</button>}
            <CopyButton text={link} main={!("share" in navigator)}>Copy the link</CopyButton>
          </div>
        </div>
      ) : (
        <Link to={`/start/${way.path}`} className={`${primary} mt-6`}>Start</Link>
      )}
      {way.path === "mac" && <MacFilm className="mt-8" />}
      {onMac && (way.path === "codex" || way.path === "claude-code") && (
        <section className="mt-10 border-t border-line pt-7">
          <h2 className="text-[22px] leading-tight font-bold tracking-tight">Or watch it being made, with {NAME} for Mac</h2>
          <p className="mt-2 mb-4 max-w-[600px] text-[16px] text-muted">{way.path === "codex" ? "Codex" : "Claude Code"} works in your app's folder, and the app changes beside it each time a file is saved. You can open the same folder in a code editor. There's one more thing to install.</p>
          <MacFilm />
          <Link to="/start/mac" className={`${secondary} mt-4`}>Use {NAME} for Mac</Link>
        </section>
      )}
      <p className="mt-5 flex flex-col items-start gap-2 text-[14.5px] font-semibold text-muted">
        {other && <Link to={`/start/${other.path}`} className={later ? secondary + " text-ink" : "hover:text-ink"}>{other.text}</Link>}
        <Link to="/start/compare" className="hover:text-ink">Compare them all</Link>
      </p>
    </>
  );
}
