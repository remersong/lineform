// One real conversation with Codex, and what Lineform did at each point in it. The lines between them draw as you reach them.
import { Play, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NAME } from "../brand";
import { under } from "./parts";

const You = ({ children }: { children: ReactNode }) => <p className="ml-auto w-fit max-w-[440px] rounded-[18px] rounded-br-[5px] bg-[#e0560b] px-[17px] py-3 font-medium text-pretty text-white">{children}</p>;
const Codex = ({ after, children }: { after: string; children: ReactNode }) => (
  <div className="max-w-[470px] text-pretty">
    <p className="mb-0.5 text-[14px] text-muted">Codex, after {after}</p>
    {children}
  </div>
);

function Turn({ does, detail, children, more }: { does: string; detail: string; children: ReactNode; /** Only the last one has it. */ more?: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => e!.isIntersecting && (e!.target.classList.add("st-on"), seen.disconnect()), { rootMargin: "0px 0px -22% 0px" });
    seen.observe(row.current!);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={row} className="grid @4xl:grid-cols-[1fr_minmax(0,410px)]">
      <div className="py-4 @4xl:py-6 @4xl:pr-14">{children}</div>
      <div className={`relative bg-[#1d4ed8] px-5 py-4 text-[#d6e0ff] @max-4xl:mb-3 @max-4xl:rounded-[16px] @4xl:px-8 @4xl:py-6 ${more ? "@4xl:rounded-b-[24px] @4xl:pb-9" : ""}`}>
        <span aria-hidden className="st-wire absolute top-[38px] -left-9 h-[3px] w-12 bg-[#1d4ed8] @max-4xl:hidden" />
        <div className="st-does">
          <p className="text-[18px] leading-snug font-bold text-white"><span className="text-[13px] font-semibold text-[#d6e0ff] @4xl:sr-only">{NAME} </span><span className="@max-4xl:block">{does}</span></p>
          <p className="mt-0.5 text-[15.5px] leading-snug text-pretty">{detail}</p>
          {more}
        </div>
      </div>
    </div>
  );
}

export function Talk() {
  const film = useRef<HTMLDialogElement>(null);
  const [watching, setWatching] = useState(false);
  return (
    <>
      <div className="mt-9">
        <div aria-hidden className="grid grid-cols-[1fr_minmax(0,410px)] text-[15px] font-semibold text-muted @max-4xl:hidden">
          <p className="pt-5">The chat</p>
          <p className="rounded-t-[24px] bg-[#1d4ed8] px-8 pt-5 text-[#d6e0ff]">{NAME}</p>
        </div>
        <Turn does="Makes the app" detail="Gives Codex the starter app, and how everything in it works">
          <You>Make me a Lineform app for a packing list. I can add things and check them off, and only I can see it.</You>
        </Turn>
        <Turn does="Saves what Codex wrote" detail="As version 2, which only the person who asked can open">
          <Codex after="1 min 43 s">Your Packing List app is drafted with private items, checkboxes, categories, and progress tracking. Open the link and keep it open so Lineform can build it.</Codex>
        </Turn>
        <Turn does="Builds it and looks for mistakes" detail="If there are any, it tells Codex what to fix">
          <You>It's open. Did it build?</You>
        </Turn>
          <Turn
            does="Waits for a yes"
            detail="Then it's on their phone"
            more={
              <div className="mt-8 border-t border-white/25 pt-6">
                <p className="text-[18px] font-bold text-white">And it stays connected</p>
                <p className="mt-0.5 text-[15.5px]">Any time later, you can ask:</p>
                <ul className="mt-2.5 space-y-2 text-[17px] leading-snug font-semibold text-white">
                  <li>“Has anyone hit an error?”</li>
                  <li>“What have people asked me to change?”</li>
                  <li>“Fix that, and make it live.”</li>
                </ul>
              </div>
            }
          >
            <Codex after="4 s">Yes! Version 2 built successfully. Your entries are private. The app is still a draft. Would you like me to make it live?</Codex>
            <button onClick={() => (setWatching(true), film.current?.showModal())} aria-label="Watch the whole thing" className="group/pic relative mt-5 block w-full max-w-[430px] overflow-hidden rounded-[16px] ring-1 ring-ink/10 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-brand">
              <img src="/start/packing-list.jpg" width={756} height={525} alt="The finished Packing List app" className="block w-full" />
              <span className="absolute right-3 bottom-3 inline-flex items-center gap-2 rounded-[11px] bg-[#17181b] px-3.5 py-2 text-[14.5px] font-semibold text-white transition group-hover/pic:bg-black"><Play aria-hidden className="size-4 fill-current" /> Watch it happen</span>
            </button>
          </Turn>
      </div>
      <p className="mt-4 text-[15px] text-pretty text-muted">A real conversation, shortened, and the app that came out of it. Codex is the part of ChatGPT that makes things. Other AIs work much the same way.</p>

      <dialog ref={film} onClose={() => setWatching(false)} onClick={(e) => e.target === film.current && film.current?.close()} className="m-auto w-[min(1080px,94vw)] overflow-visible rounded-[16px] bg-transparent backdrop:bg-black/90">
        {watching && (
          <>
            <video src="/films/codex-packing.mp4" poster="/films/codex-packing.jpg" width={1280} height={820} autoPlay muted playsInline controls aria-label="Codex making the packing list app, and the app opening. The waiting is sped up." className="block h-auto w-full rounded-[16px]" />
            <div className="mt-3 flex items-center justify-between gap-4 text-[15px] text-white">
              <p>54 seconds, no sound. The waiting is sped up.</p>
              <button onClick={() => film.current?.close()} className={`inline-flex items-center gap-1.5 ${under} !decoration-white/50`}><X aria-hidden className="size-4" /> Close</button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
