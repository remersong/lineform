// The same three steps, three times: what you do yourself is orange, and there's less of it each time.
import { Folder, FolderDown, FolderUp, Pencil } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { NAME } from "../brand";
import { Film, windowFrame } from "../pages/film";
import { More } from "./parts";

const STEPS = [
  { icon: FolderDown, name: "Get the app" },
  { icon: Pencil, name: "Change it" },
  { icon: FolderUp, name: "Send it back" },
];
const LATE = ["1.05s", "2.1s", "3.2s"]; // when the folder gets to each

/** `who` does each step. The ones you do are marked. */
function Track({ who }: { who: { you?: boolean; by: string }[] }) {
  const track = useRef<HTMLDivElement>(null);
  const play = () => {
    const el = track.current!;
    el.classList.remove("st-go");
    void el.offsetWidth; // starts the animation again
    el.classList.add("st-go");
  };
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => e!.isIntersecting && (play(), seen.disconnect()), { threshold: 0.9 });
    seen.observe(track.current!);
    return () => seen.disconnect();
  }, []);
  const mini = "relative z-1 h-[86px] overflow-hidden rounded-[12px] border-[3px] border-[#16161a] bg-white @4xl:h-[136px] @4xl:rounded-[18px] @4xl:border-4 dark:border-[#4a4a52]";
  return (
    <div ref={track} onMouseEnter={play} className="st-track relative grid grid-cols-[var(--m)_1fr_1fr_1fr_var(--m)] items-start">
      <span aria-hidden className="absolute inset-x-[calc(var(--m)/2)] top-[calc(var(--top)+var(--s)/2-1px)] h-[3px] bg-ink/15" />
      <div className={mini}><img src="/start/starter.png" alt="The starter app" className="w-full" /></div>
      {STEPS.map(({ icon: Icon, name }, i) => {
        const { you, by } = who[i]!;
        return (
          <div key={name} className="px-0.5 pt-[var(--top)] text-center">
            <span
              style={{ animationDelay: LATE[i] }}
              className={`st-dot relative z-1 mx-auto mb-2 grid size-[var(--s)] place-items-center rounded-full @4xl:mb-3 ${you ? "bg-[#e0560b] text-white" : "bg-canvas text-ink/40 ring-[3px] ring-ink/15 ring-inset"}`}
            >
              <Icon aria-hidden className="size-[44%]" strokeWidth={2} />
            </span>
            <b className={`block text-[12.5px] leading-tight tracking-[-0.01em] whitespace-nowrap @4xl:text-[16px] ${you ? "font-bold" : "font-semibold text-muted"}`}>{name}</b>
            <span className="block text-[12.5px] leading-tight text-muted @4xl:mt-0.5 @4xl:text-[14.5px]">{by}</span>
          </div>
        );
      })}
      <div className={`st-end ${mini}`}>
        <img src="/start/starter.png" alt="" className="w-full" />
        <img src="/start/freezer.jpg" alt="Freezer, an app made from it" className="st-after absolute inset-0 w-full" />
      </div>
      <span aria-hidden className="st-folder absolute top-[calc(var(--top)+var(--s)/2-var(--f)/2)] z-2 grid size-[var(--f)] place-items-center rounded-[28%] bg-ink text-canvas"><Folder className="size-[62%]" /></span>
    </div>
  );
}

export function Way({ id, title, about, buttons, who, ask, children }: { id: string; title: string; about: ReactNode; buttons: ReactNode; who: { you?: boolean; by: string }[]; ask?: string; /** More about it, folded away. */ children?: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-line py-9 @4xl:py-12">
      <div className="grid gap-x-14 gap-y-8 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,11fr)] @4xl:items-center">
        <div>
          <h3 className="text-[25px] leading-tight font-bold tracking-[-0.025em]">{title}</h3>
          <div className="mt-2 max-w-[46ch] text-pretty text-muted">{about}</div>
          <div className="mt-5 flex flex-wrap gap-2.5">{buttons}</div>
        </div>
        <div className="min-w-0">
          {ask && <p className="mb-6 w-fit rounded-[18px] rounded-bl-[5px] bg-[#e0560b] px-[18px] py-3 text-[17px] leading-snug font-semibold text-white @4xl:text-[18px]">“{ask}”</p>}
          <Track who={who} />
        </div>
      </div>
      {children}
    </section>
  );
}

const FILES: [string, ReactNode][] = [
  ["src/App.tsx", "The screens. Start here."],
  ["src/index.css", "Colors and fonts"],
  ["src/data.ts", "What it saves, and how it gets it back"],
  ["src/card.tsx", "What it shows in your library"],
  ["lineform.json", "Its name, its icon, and who can see what"],
  ["server/index.ts", "Code that runs on our side. Delete it if you don't need any."],
  ["AGENTS.md", "How it all works. Your AI reads this, and you can too."],
  ["EXAMPLES.md", "Three complete small apps to copy from"],
  ["lineform.mjs", "Runs the app on your computer and uploads it"],
];

export const InTheFolder = () => (
  <More title="What's in the folder" className="mt-7">
    <div className="mt-5 grid gap-x-14 gap-y-8 @4xl:grid-cols-2">
      <dl className="grid h-fit grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[15px] leading-snug">
        {FILES.map(([file, what]) => (
          <div key={file} className="contents">
            <dt className="font-mono text-[13.5px] leading-[1.45] font-medium">{file}</dt>
            <dd className="text-muted">{what}</dd>
          </div>
        ))}
      </dl>
      <div className="min-w-0">
        <h4 className="text-[17px] font-bold">In VS Code, or any editor</h4>
        <p className="mt-1 text-pretty text-muted">It's React, TypeScript and Tailwind, and you can import other npm packages. There's nothing to install except Node. In the folder:</p>
        <pre className="mt-3.5 overflow-x-auto rounded-[12px] bg-[#17181b] px-4 py-3.5 font-mono text-[13px] leading-[1.8] text-white ring-1 ring-white/10 select-text">
          <i className="text-white/55 not-italic"># runs it, and updates as you save</i>{"\n"}npm run dev{"\n\n"}
          <i className="text-white/55 not-italic"># uploads it, for only you to see</i>{"\n"}node lineform.mjs save "First"{"\n\n"}
          <i className="text-white/55 not-italic"># makes that the version people get</i>{"\n"}node lineform.mjs live{"\n"}
        </pre>
        <p className="mt-3 text-pretty text-muted">The first one opens a page to sign in. Or skip the terminal and use the Upload button here.</p>
      </div>
    </div>
  </More>
);

export const TheMacApp = () => (
  <More title="See it working" className="mt-7">
    <div className="mt-5 grid items-center gap-x-14 gap-y-6 @4xl:grid-cols-[minmax(0,11fr)_minmax(0,5fr)]">
      <Film name="mac" size={[1600, 1000]} label="The Mac app, with the app changing beside its folder as a file is saved, then going back to Lineform" className={windowFrame} />
      <div className="space-y-3 text-pretty text-muted">
        <p>That's Good Dog, a real app. Each time a file is saved, the app beside it changes. One button sends it to {NAME} as a new version.</p>
        <p>Use the editor you like. Or type what you want, and it opens the folder in Claude Code or Codex with that written.</p>
      </div>
    </div>
  </More>
);
