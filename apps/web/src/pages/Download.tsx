// The landing page's download links: /download/mac installs the Mac app (ADR-043), and /download/iphone waits for the App Store.
import type { ReactNode } from "react";
import { NAME } from "../brand";
import { CopyButton } from "../start/parts";
import { EndMark, MARK } from "./landing-line";

const focus = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d4ed8]";
const button = `inline-flex h-13 items-center rounded-full bg-[#17181b] px-7 text-[17px] font-semibold text-white active:scale-[0.98] ${focus}`;
const link = `font-semibold underline decoration-2 underline-offset-4 ${focus}`;

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="h-full overflow-x-hidden overflow-y-auto bg-white text-[18px] leading-[1.55] text-[#17181b] [color-scheme:light]">
      <div className="mx-auto grid min-h-full w-full max-w-[1100px] gap-x-24 px-5 pb-16 sm:px-8 lg:grid-cols-[auto_1fr]">
        {/* The line hasn't reached the logo yet. */}
        <div aria-hidden className={`relative h-[230px] lg:h-[560px] ${MARK}`}>
          <span className="absolute top-0 bottom-[110px] left-0 w-2.5 bg-[#ecedef] lg:bottom-[175px] lg:w-4" />
          <span className="absolute top-0 left-0 h-[36%] w-2.5 rounded-b-full bg-[linear-gradient(#fdc20c,#f3863c,#e93e3a)] lg:w-4" />
          <span className="absolute inset-x-0 bottom-0"><EndMark label="" /></span>
        </div>
        <div className="min-w-0 pt-9 lg:pt-28">
          <h1 className="max-w-[14ch] text-[clamp(40px,6vw,76px)] leading-[1] font-semibold tracking-[-0.045em] text-balance">{title}</h1>
          {children}
        </div>
      </div>
    </main>
  );
}

const List = ({ items }: { items: string[] }) => <ul className="mt-2 space-y-1.5">{items.map((a) => <li key={a}>{a}</li>)}</ul>;

function Mac() {
  const command = `curl -fsSL ${location.origin}/mac.sh | bash`;
  return (
    <Page title={`${NAME} for Mac`}>
      <p className="mt-6 max-w-[52ch] text-pretty">Your apps as folders on your Mac. Change one in your own editor, or ask Claude Code or Codex, and watch the app change beside it.</p>
      <h2 className="mt-10 text-[22px] font-semibold">Install it</h2>
      <ol className="mt-2 max-w-[58ch] list-decimal space-y-1.5 pl-6">
        <li>Open Terminal. It's in Applications, inside Utilities.</li>
        <li>Paste this line and press Return.</li>
      </ol>
      <pre className="mt-4 max-w-[640px] overflow-x-auto rounded-[12px] bg-[#f4f5f6] px-4 py-3.5 font-mono text-[15px] select-text">{command}</pre>
      <div className="mt-3"><CopyButton main text={command}>Copy</CopyButton></div>
      <p className="mt-4 max-w-[58ch] text-pretty">It downloads about 120 MB, puts {NAME} in your Applications folder and opens it. After that it updates itself. It needs macOS 13 or newer.</p>
      <h2 className="mt-10 text-[22px] font-semibold">What it does</h2>
      <List items={["Puts any of your apps in a folder on your Mac", "Shows a live preview that updates when you save a file", "Opens the folder in Claude Code or Codex with what you want written", "Saves your changes as a new version with one button", "Gets the newest version when it was changed somewhere else"]} />
      <h2 className="mt-10 text-[22px] font-semibold">Why Terminal?</h2>
      <p className="mt-2 max-w-[58ch] text-pretty">
        Apple hasn't checked this app yet, so macOS would block an ordinary download of it. You can <a href="/mac.sh" className={link}>read what the line runs</a> first. To remove the app, drag it to the Trash. Your apps' folders stay.
      </p>
      <p className="mt-10 max-w-[58ch] text-pretty">
        <a href="/start/mac" className={link}>Make an app with it, step by step</a>. You don't need it to make one: <a href="/start" className={link}>there are other ways</a>, or you can edit the code in your browser.
      </p>
      <p className="mt-6"><a href="/" className={link}>Back</a></p>
    </Page>
  );
}

function IPhone() {
  return (
    <Page title={`${NAME} for iPhone is coming soon.`}>
      <h2 className="mt-10 text-[22px] font-semibold">What it will add</h2>
      <List items={["Each app opens full screen", "The dial for switching between apps", "Reminders on the lock screen", "Your library opens without a connection"]} />
      <p className="mt-8 max-w-[52ch] text-pretty">Until then, open this site in your iPhone's browser. Your apps and everything in them will be there when the iPhone app comes out.</p>
      <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
        <a href="/signin" className={button}>Open {NAME} in the browser</a>
        <a href="/" className={link}>Back</a>
      </div>
    </Page>
  );
}

export default function Download() {
  return location.pathname.endsWith("/mac") ? <Mac /> : <IPhone />;
}
