// The walkthrough (ADR-040): from no app to a live one, with the AI someone has. /start asks what they want and which AI they have, and
// suggests one way (start/Begin.tsx). Each AI's steps are at /start/<ai>, and /start/compare has them all side by side. Works before signing in, and New app opens it too.
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { renderSVG } from "uqr";
import type { Account } from "../api";
import { NAME } from "../brand";
import { AppIcon } from "../components";
import { Link, navigate } from "../router";
import { CopyButton, primary, secondary } from "../start/parts";
import { Begin } from "../start/Begin";
import { HowToDecide } from "../start/HowToDecide";
import { isPath, useProgress, useSaved, type Saved } from "../start/progress";
import { add, CLAUDE_PRICE, onMac, onPhone, PATHS, stepsFor, type Step } from "../start/steps";

export function Start({ ai, account, onSignedIn, onUpload }: { /** The AI in the address; without one, the comparison. */ ai?: string; account: Account | null; onSignedIn: () => void; onUpload?: () => void }) {
  const { saved, update, reset } = useSaved(isPath(ai) ? ai : null);
  const chosen = isPath(ai) ? PATHS.find((p) => p.id === ai)! : null;
  const progress = useProgress(account, saved, update);
  const { app } = progress;
  const comparing = ai === "compare";
  const steps = chosen ? stepsFor(chosen.id, { account, onSignedIn, saved, update, progress }) : [];
  // Something that ticks itself also ticks what came before it: an app that exists means the connecting worked.
  const reached = steps.reduce((last, s, i) => (s.auto && s.isDone && s.id !== "sign-in" ? i : last), -1);
  const isDone = (s: Step, i: number) => s.isDone || (i < reached && s.id !== "sign-in" && s.id !== "try" && s.id !== "change");
  const current = steps.findIndex((s, i) => !isDone(s, i));
  const [open, setOpen] = useState<string | null>(null);
  const currentId = steps[current]?.id;
  useEffect(() => setOpen(null), [currentId, saved.path]); // moving on closes a step opened by hand

  // Setting up is once; the rest is for every app, so its numbers start again at 1.
  const once = steps.filter((s) => s.once);
  const each = steps.filter((s) => !s.once);
  const setUp = once.length > 0 && steps.every((s, i) => !s.once || isDone(s, i));
  const [showSetup, setShowSetup] = useState(false);
  useEffect(() => {
    if (setUp && saved.path && saved.path !== "paste" && saved.path !== "grok" && !saved.setUp.includes(saved.path)) update({ setUp: [...saved.setUp, saved.path] });
  }, [setUp, saved.path, saved.setUp, update]);

  const finished = steps.length > 0 && (current === -1 || steps.at(-1)!.isDone);
  useEffect(() => {
    if (finished && !saved.finished) update({ finished: true });
  }, [finished, saved.finished, update]);
  // Back at the first question with an app that's done: this is another one. Before they type, so nothing they write is lost.
  useEffect(() => {
    if (!ai && saved.finished) reset();
  }, [ai, saved.finished, reset]);
  const top = useRef<HTMLDivElement>(null);
  const wasFinished = useRef(finished);
  useEffect(() => {
    if (finished && !wasFinished.current) top.current?.scrollIntoView();
    wasFinished.current = finished;
  }, [finished]);
  const list = (some: Step[]) => (
    <ol className="mt-2 border-t border-line">
      {some.map((s, n) => {
        const i = steps.indexOf(s);
        return (
          <StepRow
            key={s.id}
            n={n + 1}
            step={s}
            done={isDone(s, i)}
            current={i === current}
            open={open === s.id || (open === null && i === current)}
            onToggle={() => setOpen(open === s.id ? null : s.id)}
            onDone={() => update({ done: add(saved.done, s.id) })}
            blocked={s.id === "idea" && !saved.idea.trim()}
          />
        );
      })}
    </ol>
  );
  return (
    <div ref={top} className="mx-auto max-w-[720px] px-5 pt-9 pb-24 sm:px-8">
      {(chosen || comparing) && (
        <Link to="/start" className="mb-3 -ml-1 inline-flex items-center gap-0.5 text-[15px] font-semibold text-muted hover:text-ink">
          <ChevronLeft className="size-4" /> {comparing ? "Back" : "Use a different AI"}
        </Link>
      )}
      {(chosen || comparing) && (
        <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.03em]">
          {comparing ? "Compare the AIs" : `${saved.existing ? `Change ${app?.name ?? "your app"}` : "Make an app"} with ${chosen!.id === "paste" ? "any chatbot" : chosen!.name}`}
        </h1>
      )}
      {comparing ? (
        <>
          <p className="mt-2 max-w-[560px] text-[16px]"><b>You only need the AI to make or change your app.</b> If you stop paying for one, your app keeps running, and {NAME} is free.</p>
          <Choose saved={saved} />
        </>
      ) : !chosen ? (
        <>
          <Unfinished saved={saved} name={app?.name} onReset={reset} />
          <Begin saved={saved} update={update} name={app?.name} />
        </>
      ) : (
        <>
          {!finished && <p className="mt-2 border-b border-line pb-5 text-[15.5px] leading-relaxed text-muted">{chosen.about.replace("Start here. ", "")} <span className="font-semibold text-ink">{chosen.cost}{chosen.costNote && `, ${chosen.costNote}`}.</span>{chosen.tip && !setUp && ` ${chosen.tip}`}{chosen.level === 4 && " If you cancel, your app keeps running."}</p>}
          {!finished && onPhone && chosen.onComputer && (
            <div className="mt-5 rounded-[14px] bg-surface px-4 py-3.5 text-[15px] leading-snug ring-1 ring-line">
              <p><b>{chosen.name} needs a {chosen.id === "mac" ? "Mac" : "computer"}.</b> Open this page on one.{chosen.id !== "mac" && ` The ${chosen.id === "codex" ? "ChatGPT" : "Claude"} app on a phone can't do these steps.`}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to={`/start/paste${saved.existing && saved.appId ? `?app=${saved.appId}` : ""}`} className={primary}>Use any chatbot here instead</Link>
                <Link to="/start/compare" className={secondary}>See the others</Link>
              </div>
            </div>
          )}
          {finished && app && <Finished app={app} onAgain={() => (reset(), top.current?.scrollIntoView())} onStepUp={chosen.id === "claude-code" ? undefined : () => navigate(`/start/claude-code?app=${app.id}`)} />}
          {!finished && (
            <>
              {!setUp && <h2 className="mt-7 text-[18px] font-bold">Set up, just this once</h2>}
              {setUp && chosen.id !== "paste" && chosen.id !== "grok" && (
                <button onClick={() => setShowSetup(!showSetup)} aria-expanded={showSetup} className="mt-6 text-[15px] text-muted hover:text-ink">
                  {chosen.name} is set up. <span className="font-semibold">{showSetup ? "Hide those steps" : "Show those steps"}</span>
                </button>
              )}
              {(!setUp || showSetup) && list(once)}
              <h2 className="mt-8 text-[18px] font-bold">{saved.existing ? "Make the change" : app ? `Your app: ${app.name}` : "Make your app"}</h2>
              {list(each)}
            </>
          )}
        </>
      )}

      <div className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-[14px]">
        {chosen && !finished && (app || saved.idea) && <button onClick={() => (reset(), top.current?.scrollIntoView())} className="font-semibold text-muted hover:text-ink">Start a different app</button>}
        {onUpload && <button onClick={onUpload} className="font-semibold text-muted hover:text-ink">Upload an app's folder instead</button>}
        {(chosen || comparing) && <a href="/start.md" target="_blank" rel="noreferrer" className="font-semibold text-muted hover:text-ink">See what your AI reads</a>}
      </div>
    </div>
  );
}

/** Four steps, the way signal strength is drawn. */
function Level({ level, label }: { level: number; label: string }) {
  return (
    <span className="mt-1.5 flex items-center gap-2">
      <span className="flex items-end gap-[3px]" aria-hidden>
        {[8, 12, 16, 20].map((h, i) => (
          <span key={h} style={{ height: h }} className={`w-[8px] rounded-[2px] ${i < level ? "bg-brand dark:bg-blue-400" : "bg-ink/12"}`} />
        ))}
      </span>
      <span className={`text-[13.5px] leading-tight ${level === 4 ? "font-bold text-brand dark:text-blue-400" : "text-muted"}`}>{label}</span>
    </span>
  );
}

/** The way back to an app they were partway through. */
function Unfinished({ saved, name, onReset }: { saved: Saved; name?: string; onReset: () => void }) {
  // Only what they came back to: not something they've just started typing.
  const [startedAt] = useState(saved.finished || !saved.path || !(saved.idea.trim() || saved.appId) ? null : saved.startedAt);
  if (startedAt !== saved.startedAt || !(saved.idea.trim() || (name && !saved.existing))) return null;
  return (
    <div className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[14px] bg-surface px-4 py-3.5 ring-1 ring-line">
      <p className="min-w-[200px] flex-1 text-[15px] leading-snug">You're partway through {saved.existing ? `changing ${name ?? "your app"}` : (name ?? "an app")} with {saved.path === "paste" ? "a chatbot" : PATHS.find((p) => p.id === saved.path)?.name}.</p>
      <Link to={`/start/${saved.path}`} className={primary}>Carry on</Link>
      <button onClick={onReset} className="text-[14px] font-semibold text-muted hover:text-ink">Start a different app</button>
    </div>
  );
}

/** Every AI side by side. */
function Choose({ saved }: { saved: Saved }) {
  const [why, setWhy] = useState(false);
  const rows = (onComputer: boolean) => (
    <ul className="border-t border-line">
      {PATHS.filter((p) => p.onComputer === onComputer && (p.id !== "mac" || onMac || onPhone)).map((p) => (
        <li key={p.id} className="border-b border-line">
          <Link to={`/start/${p.id}${saved.finished ? "?new" : ""}`} className="grid w-full grid-cols-[1fr_auto] gap-x-6 gap-y-1 py-4 text-left transition hover:bg-ink/[0.03] sm:grid-cols-[156px_1fr_126px]">
            <span>
              <span className="block text-[18px] leading-snug font-bold">{p.name}</span>
              {p.level ? <Level level={p.level} label={p.expect} /> : <span className="mt-1.5 block text-[13.5px] leading-tight text-muted">{p.expect}</span>}
            </span>
            <span className="text-right text-[15px] leading-[25px] font-semibold sm:order-last">{p.cost}{p.costNote && <span className="block text-[13.5px] leading-tight font-normal text-muted">{p.costNote}</span>}</span>
            <span className="col-span-2 text-[15px] leading-snug sm:col-span-1">
              {onPhone ? p.about.replace("Start here. ", "") : p.about}
              <span className="mt-1 block text-muted">{saved.setUp.includes(p.id) ? "You've already set this up." : `You need: ${p.needs[0]!.toLowerCase() + p.needs.slice(1)}`}</span>
              {p.tip && !saved.setUp.includes(p.id) && <span className="mt-1 block">{p.tip}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <div>
      <button onClick={() => setWhy(!why)} aria-expanded={why} aria-controls="how-to-decide" className="mt-2 inline-flex items-center gap-1 text-[16px] font-semibold text-brand hover:underline dark:text-blue-400">
        How to decide <ChevronDown className={`size-4 transition ${why ? "rotate-180" : ""}`} />
      </button>
      {why && <HowToDecide />}
      <div className="mt-6" />
      {/* On a phone, what works there comes first. */}
      {onPhone ? (
        <>
          <h2 className="mb-3 text-[18px] font-bold">Works on this device</h2>
          {rows(false)}
          <h2 className="mt-9 mb-3 text-[18px] font-bold">Needs a computer</h2>
          {rows(true)}
        </>
      ) : (
        <>
          {rows(true)}
          <h2 className="mt-9 mb-3 text-[18px] font-bold">Nothing to install</h2>
          {rows(false)}
        </>
      )}
      <p className="mt-4 text-[14.5px] text-muted">What an AI costs goes to the company that makes it, and prices are for the US. You can switch at any point: they all work on the same app.</p>
    </div>
  );
}

function StepRow({ n, step, done, current, open, onToggle, onDone, blocked }: { n: number; step: Step; done: boolean; current: boolean; open: boolean; onToggle: () => void; onDone: () => void; blocked: boolean }) {
  const row = useRef<HTMLLIElement>(null);
  const first = useRef(true);
  // Bring the next step into view when this one finishes, but not on the first look at the page.
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (current) row.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }, [current]);
  return (
    <li ref={row} aria-current={current ? "step" : undefined} className="grid scroll-mt-6 grid-cols-[30px_minmax(0,1fr)] gap-x-3 border-b border-line py-4 sm:grid-cols-[38px_minmax(0,1fr)]">
      <span className={`pt-px text-[17px] font-extrabold ${current ? "text-brand dark:text-blue-400" : "text-muted/60"}`}>{n}</span>
      <div className="min-w-0">
        <button onClick={onToggle} aria-expanded={open} className={`w-full text-left text-[17px] leading-snug font-bold ${open || current ? "" : "text-ink/60 hover:text-ink"}`}>{step.title}{done && <span className="sr-only"> (done)</span>}</button>
        {open && (
          <div className="mt-2.5 text-[15.5px] leading-relaxed">
            {step.body}
            {step.see && <p className="mt-3 text-[14.5px] text-muted"><b>You'll see:</b> {step.see}</p>}
            {step.note && <p className="mt-3 border-l-[3px] border-line pl-3 text-[14.5px] leading-relaxed"><b>{step.note.title}.</b> {step.note.text}</p>}
            {!done && !step.auto && step.id !== "try" && <button onClick={onDone} disabled={blocked} className={`${secondary} mt-4`}>Next</button>}
            {current && step.auto && <p className="mt-3 text-[14.5px] text-muted">This moves on by itself once it's done.</p>}
            <Help step={step} onSkip={!done && step.auto && step.id === "change" ? onDone : undefined} />
          </div>
        )}
      </div>
    </li>
  );
}

function Help({ step, onSkip }: { step: Step; onSkip?: () => void }) {
  return (
    <div className="mt-4 text-[14.5px]">
      <details className="group">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
          This isn't what I see <ChevronDown className="size-4 transition group-open:rotate-180" />
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">{step.help.map((h: ReactNode, i) => <li key={i}>{h}</li>)}</ul>
        {step.ask && (
          <div className="mt-3 space-y-2">
            <p>Or send your AI this: <span className="text-muted">{step.ask}</span></p>
            <CopyButton text={step.ask}>Copy</CopyButton>
          </div>
        )}
      </details>
      {onSkip && <button onClick={onSkip} className="mt-2 font-semibold text-muted hover:text-ink">Skip this step</button>}
    </div>
  );
}

function Finished({ app, onAgain, onStepUp }: { app: Parameters<typeof AppIcon>[0]["app"] & { id: string; name: string }; onAgain: () => void; /** Carry on with this app in Claude Code. */ onStepUp?: () => void }) {
  const url = `${location.origin}/apps/${app.id}`;
  const local = location.hostname === "localhost";
  return (
    <section className="flex flex-col gap-6 border-b border-line py-7 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          <AppIcon app={app} size={52} />
          <h2 className="text-[24px] leading-tight font-extrabold tracking-tight">{app.name} is live</h2>
        </div>
        <p className="mt-3 text-[15.5px]">
          {local ? "On your computer it's at the address below." : "Scan the code to open it on your phone."} To let other people use it, invite them from its page.
        </p>
        <p className="mt-1 text-[13.5px] break-all text-muted select-text">{url}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to={`/apps/${app.id}`} className={primary}>Open {app.name}</Link>
          <Link to={`/apps/${app.id}/manage`} className={secondary}>Share or change it</Link>
          <button onClick={onAgain} className={secondary}>Make another</button>
        </div>
        {onStepUp && (
          <p className="mt-6 max-w-[520px] text-[15px] leading-relaxed">
            <b>Want {app.name} to be better?</b> Claude Code can carry on with the same app, and the steps are much like these. It's what we'd use to turn a first version into something you open every day. It needs Claude Pro, {CLAUDE_PRICE}.{" "}
            <button onClick={onStepUp} className="font-semibold text-brand hover:underline dark:text-blue-400">Continue {app.name} in Claude Code</button>
          </p>
        )}
      </div>
      {/* The code must be dark on white to scan, whatever the theme. */}
      {!local && <div role="img" aria-label={`A code that opens ${app.name}`} className="w-[150px] shrink-0 rounded-[14px] bg-white p-2.5 ring-1 ring-line [&_svg]:block [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: renderSVG(url, { border: 0 }) }} />}
    </section>
  );
}
