// Why the AI you pick matters, for someone who has never seen an app's code: an app is several files, and one change touches a few.
import { CLAUDE_PRICE } from "./steps";

const FILES: { name: string; is: string; changes?: string }[] = [
  { name: "App.tsx", is: "The list of chores", changes: "show the date" },
  { name: "Chore.tsx", is: "One chore's screen", changes: "pick the date" },
  { name: "data.ts", is: "What gets saved", changes: "save the date" },
  { name: "server.ts", is: "Reminders", changes: "remind on that date" },
  { name: "card.tsx", is: "Its picture in your library" },
  { name: "index.css", is: "Colors and lettering" },
];

export function HowToDecide() {
  return (
    <section id="how-to-decide" className="mt-6 space-y-4 border-t border-line pt-5 text-[15.5px] leading-relaxed">
      <h2 className="text-[20px] leading-tight font-bold">An app is a folder of files</h2>
      <p>Even a small app has several, and they depend on each other. Say you have an app for chores, and you ask for a due date on each one. Four files have to change, and they have to agree:</p>
      <ul className="rounded-[14px] bg-surface py-2 ring-1 ring-line" aria-label="The files in a chores app">
        {FILES.map((f) => (
          <li key={f.name} className={`grid grid-cols-[22px_1fr] items-start gap-x-2.5 px-4 py-1.5 sm:grid-cols-[22px_100px_1fr_170px] ${f.changes ? "" : "text-muted"}`}>
            <svg viewBox="0 0 18 22" className={`mt-0.5 h-[21px] w-[17px] ${f.changes ? "text-brand dark:text-blue-400" : "text-muted/50"}`} aria-hidden>
              <path d="M2 1h14a1 1 0 0 1 1 1v13l-6 6H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1Z" fill={f.changes ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span className="font-mono text-[13.5px] leading-[25px]">{f.name}</span>
            <span className="col-start-2 text-[14.5px] leading-snug sm:col-start-auto sm:leading-[25px]">{f.is}</span>
            {f.changes && <span className="col-start-2 text-[14.5px] leading-snug font-semibold text-brand dark:text-blue-400 sm:col-start-auto sm:text-right sm:leading-[25px]">{f.changes}</span>}
          </li>
        ))}
      </ul>
      <p><b>A chatbot</b> works inside a conversation. It writes the files out and has to keep all of them in mind. That's fine for a few. As the app grows it starts to lose track, and a change in one file breaks another.</p>
      <p><b>Codex and Claude Code</b> were made for working in a folder of files. They open the ones they need, change only the lines that matter, and fix what they broke. Claude Code also runs the app and looks at it. So your app can keep growing and still work.</p>
      <ul className="space-y-1.5">
        <li><b>Seeing if this is for you?</b> Codex. It's free to try.</li>
        <li><b>Making something you'll use every day?</b> Claude Code, for {CLAUDE_PRICE}.</li>
        <li><b>Can't install anything, or it's a tiny app?</b> Grok if you pay for it, Claude chat, or copy and paste with any other chatbot.</li>
      </ul>
    </section>
  );
}
