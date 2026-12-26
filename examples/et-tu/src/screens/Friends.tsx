// What friends are eating, and which places are winning.
import { lineform } from "@lineform/sdk";
import { PullToRefresh } from "@lineform/ui";
import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { useNav } from "../App";
import { LaurelMark, Wrap } from "../art";
import { useEtTu, verdict, type LoggedWrap, type Run } from "../data";
import { Button, Face, first, names, Nothing, Score, TOP, when } from "../ui";

export function Friends() {
  const store = useEtTu();
  const { open, go } = useNav();
  const [view, setView] = useState<"latest" | "best">("latest");
  const others = store.people.filter((p) => !p.isYou);
  const you = store.person(store.me);
  if (!store.ready) return null;
  return (
    <div className="flex h-full flex-col bg-parm">
      <header className="shrink-0 px-5" style={{ paddingTop: TOP, paddingRight: "calc(20px + var(--lineform-capsule-width, 0px))" }}>
        <div role="tablist" className="flex gap-5 font-fat text-[27px] leading-[1.12]">
          {(["latest", "best"] as const).map((v) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => (lineform.haptics.selection(), setView(v))} className={`border-b-[3px] pb-0.5 ${view === v ? "border-ink" : "border-transparent text-ink/60"}`}>
              {v === "latest" ? "Latest" : "Best"}
            </button>
          ))}
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <PullToRefresh onRefresh={store.reload}>
          <div className="min-h-full pb-14">
            <div className="flex gap-4 overflow-x-auto px-5 pb-3 pt-5 [scrollbar-width:none]">
              {[you, ...others].map((p) => (
                <button key={p.id} onClick={() => open({ kind: "person", id: p.id })} className="flex w-[58px] shrink-0 flex-col items-center gap-1.5 active:scale-95">
                  <Wrap look={p.look} size={42} mood={0.78} />
                  <span className="w-full truncate text-center text-[14px] font-bold">{first(p)}</span>
                </button>
              ))}
            </div>
            {view === "latest" ? (
              <>
                {store.runs.map((r) => <RunCard key={r.id} run={r} />)}
                {store.wraps.length ? (
                  <ul className="px-5 pt-2">{store.wraps.slice(0, 80).map((w) => <FeedItem key={w.id} wrap={w} />)}</ul>
                ) : (
                  <Nothing look={you.look} mood={0.55} title="No wraps yet" text="Log your first one and start the argument.">
                    <Button onClick={() => open({ kind: "log" })}>Log a wrap</Button>
                  </Nothing>
                )}
                {!others.length && store.wraps.length > 0 && <p className="mx-5 mt-4 rounded-[18px] bg-[#fffdf6]/70 px-4 py-3.5 text-[15.5px] leading-snug">It’s just you so far. Share Et Tu from its icon in the corner; everyone who joins shows up here.</p>}
              </>
            ) : store.best.length ? (
              <Best />
            ) : (
              <Nothing look={you.look} mood={0.55} title="No champion yet" text="Places rank here once someone logs a wrap.">
                <Button onClick={() => go("find")}>Find a wrap</Button>
              </Nothing>
            )}
          </div>
        </PullToRefresh>
      </div>
    </div>
  );
}

/** The wrap says it: the friend's avatar with the face that wrap earned, and their words in its mouth. */
export function FeedItem({ wrap: w }: { wrap: LoggedWrap }) {
  const store = useEtTu();
  const { open } = useNav();
  const who = store.person(w.ownerId);
  const cheers = store.cheersFor(w.id);
  const said = store.commentsFor(w.id).length;
  const on = cheers.includes(store.me);
  return (
    <li className="flex gap-3 pb-7">
      <div className="shrink-0 pt-1"><Face person={who} size={58} score={w.score} onClick={() => open({ kind: "person", id: w.ownerId })} /></div>
      <div className="min-w-0 flex-1">
        <p className="text-[15.5px] leading-snug">
          <span className="font-bold">{first(who)}</span> at{" "}
          <button onClick={() => open({ kind: "place", place: w.place })} className="text-left font-bold underline decoration-ink/35 decoration-2 underline-offset-[3px] active:opacity-60">{w.place.name}</button>
          <span className="text-ink/70">, {when(w.at)}</span>
        </p>
        <button onClick={() => open({ kind: "thread", wrap: w })} className="relative mt-2 block w-full rounded-[20px] rounded-tl-[6px] bg-[#fffdf6] px-4 py-3 text-left active:opacity-80">
          <svg aria-hidden className="absolute -left-[9px] top-2.5" width="12" height="16" viewBox="0 0 12 16"><path d="M12 0 C10 6 6 9 0 10 C5 12 9 13 12 13 Z" fill="#fffdf6" /></svg>
          <span className="flex items-baseline justify-between gap-3">
            <span className="font-fat text-[20px] leading-tight">{verdict(w.score)}</span>
            <Score value={w.score} size={24} />
          </span>
          {w.text && <span className="mt-1 block text-[16.5px] leading-snug">{w.text}</span>}
          {(!!w.notes?.length || w.price != null) && <span className="mt-1.5 block text-[14.5px] leading-snug text-ink/70">{[...(w.notes ?? []), ...(w.price != null ? [`$${w.price % 1 ? w.price.toFixed(2) : w.price}`] : [])].join(", ")}</span>}
        </button>
        <div className="mt-1 flex items-center gap-1 text-[14.5px] font-bold">
          <button
            aria-pressed={on}
            aria-label={`Hail this wrap, ${cheers.length} so far`}
            onClick={() => {
              lineform.haptics.impact(on ? "light" : "medium");
              void store.cheer(w.id, !on);
            }}
            className="-ml-2 flex h-11 items-center gap-1.5 rounded-full px-2 active:scale-95"
          >
            <LaurelMark size={24} on={on} /> {cheers.length ? cheers.length : "Hail"}
          </button>
          <button onClick={() => open({ kind: "thread", wrap: w })} className="flex h-11 items-center gap-1.5 rounded-full px-2 active:scale-95">
            <MessageCircle size={20} strokeWidth={2.5} /> {said || "Reply"}
          </button>
        </div>
      </div>
    </li>
  );
}

/** Someone's going. Are you? */
function RunCard({ run }: { run: Run }) {
  const store = useEtTu();
  const { open } = useNav();
  const mine = run.ownerId === store.me;
  const who = store.person(run.ownerId);
  const joined = store.joinedBy(run.id);
  const on = joined.includes(store.me);
  const soon = Date.parse(run.at) - Date.now() < 3 * 60_000;
  const time = new Date(run.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <div className="mx-5 mb-5 mt-1 rounded-[24px] bg-ink p-5 text-white">
      <p className="font-fat text-[22px] leading-[1.18]">
        {mine ? "You’re" : `${first(who)} is`} getting a wrap at <button onClick={() => open({ kind: "place", place: run.place })} className="text-left underline decoration-white/40 decoration-2 underline-offset-4">{run.place.name}</button> {soon ? "now" : `at ${time}`}
      </p>
      <div className="mt-4 flex items-center gap-3">
        <span className="flex -space-x-2.5">{[run.ownerId, ...joined].slice(0, 5).map((id) => <Wrap key={id} look={store.person(id).look} size={32} mood={0.85} />)}</span>
        <span className="min-w-0 flex-1 text-[15px] leading-snug text-white/80">{on && joined.length === 1 ? `With ${first(who)}` : joined.length ? `${names(joined.map((j) => first(store.person(j))))} ${joined.length === 1 && !joined.includes(store.me) ? "is" : "are"} in` : mine ? "Nobody’s in yet" : "Et tu?"}</span>
        {mine ? (
          <button onClick={() => void store.endRun(run.id)} className="h-11 rounded-[14px] bg-white/15 px-4 text-[15.5px] font-bold active:scale-95">Call it off</button>
        ) : (
          <button
            aria-pressed={on}
            onClick={() => {
              lineform.haptics.impact("medium");
              void store.join(run.id, !on);
            }}
            className={`h-11 rounded-[14px] px-4 text-[15.5px] font-bold active:scale-95 ${on ? "bg-white/15" : "bg-parm text-ink"}`}
          >
            {on ? "You’re in" : "I’m in"}
          </button>
        )}
      </div>
    </div>
  );
}

function Best() {
  const store = useEtTu();
  const { open } = useNav();
  const [top, ...rest] = store.best;
  return (
    <div className="px-5 pt-2">
      <button onClick={() => open({ kind: "place", place: top!.place })} className="flex w-full items-end gap-4 pb-6 text-left active:opacity-70">
        <Wrap size={104} mood={Math.max(0.75, top!.average / 5)} crown />
        <span className="min-w-0 flex-1 pb-1">
          <Score value={top!.average} size={46} />
          <span className="mt-1.5 block font-fat text-[25px] leading-[1.1]">{top!.place.name}</span>
          <span className="mt-1 block text-[15px] text-ink/75">{eaten(top!.wraps, store)}</span>
        </span>
      </button>
      <ol start={2}>
        {rest.slice(0, 40).map((b, i) => (
          <li key={b.place.id}>
            <button onClick={() => open({ kind: "place", place: b.place })} className="flex min-h-[66px] w-full items-center gap-4 border-t-2 border-ink/12 py-2.5 text-left active:opacity-60">
              <span className="w-7 shrink-0 text-center font-fat text-[19px] text-ink/60">{i + 2}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17.5px] font-bold">{b.place.name}</span>
                <span className="block truncate text-[14.5px] text-ink/70">{eaten(b.wraps, store)}</span>
              </span>
              <Score value={b.average} size={24} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
const eaten = (wraps: LoggedWrap[], store: ReturnType<typeof useEtTu>) => `${wraps.length} ${wraps.length === 1 ? "wrap" : "wraps"} by ${names([...new Set(wraps.map((w) => w.ownerId))].map((id) => (id === store.me ? "you" : first(store.person(id)))))}`;
