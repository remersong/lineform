// Where the landing page's download links go until there's something to download: /download/iphone and /download/mac.
import { NAME } from "../brand";
import { CORNER, EndMark, LINE, MARK } from "./landing-line";

const PAGES = {
  iphone: {
    device: "iPhone",
    adds: ["Each app opens full screen", "The dial for switching between apps", "Reminders on the lock screen", "Your library opens without a connection"],
    now: "Until then, open this site in your iPhone's browser. Your apps and everything in them will be there when the iPhone app comes out.",
  },
  mac: {
    device: "Mac",
    adds: ["Your apps as folders, to open in any editor", "A live preview that updates when you save a file", "One button to save your changes as a new version", "One button to get the newest version"],
    now: "Until then, you can edit an app's code in your browser, or have Codex or Claude Code work on it in a folder.",
  },
};

export default function Download() {
  const page = PAGES[location.pathname.endsWith("/mac") ? "mac" : "iphone"];
  const focus = "focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-[#1d4ed8]";
  return (
    <main className="h-full overflow-x-hidden overflow-y-auto bg-white text-[18px] leading-[1.55] text-[#17181b] [color-scheme:light]">
      <div className="mx-auto grid min-h-full w-full max-w-[1100px] gap-x-24 px-5 pb-16 sm:px-8 lg:grid-cols-[auto_1fr]">
        {/* The line hasn't reached the logo yet. */}
        <div aria-hidden className="relative h-[330px] lg:h-[560px]" style={{ width: MARK }}>
          <span className="absolute top-0 bg-[#ecedef]" style={{ left: CORNER - LINE / 2, width: LINE, bottom: MARK - CORNER }} />
          <span className="absolute top-0 h-[36%] rounded-b-full bg-[linear-gradient(#fdc20c,#f3863c,#e93e3a)]" style={{ left: CORNER - LINE / 2, width: LINE }} />
          <span className="absolute bottom-0 left-0"><EndMark label="" /></span>
        </div>
        <div className="pt-12 lg:pt-28">
          <h1 className="max-w-[14ch] text-[clamp(40px,6vw,76px)] leading-[1] font-semibold tracking-[-0.045em] text-balance">{NAME} for {page.device} is coming soon.</h1>
          <h2 className="mt-10 text-[22px] font-semibold">What it will add</h2>
          <ul className="mt-2 space-y-1.5">{page.adds.map((a) => <li key={a}>{a}</li>)}</ul>
          <p className="mt-8 max-w-[52ch] text-pretty">{page.now}</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4">
            <a href="/signin" className={`inline-flex h-13 items-center rounded-full bg-[#17181b] px-7 text-[17px] font-semibold text-white active:scale-[0.98] ${focus}`}>Open {NAME} in the browser</a>
            <a href="/" className={`font-semibold underline decoration-2 underline-offset-4 ${focus}`}>Back</a>
          </div>
        </div>
      </div>
    </main>
  );
}
