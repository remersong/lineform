// Where's the nearest one? A line of dressing runs from you through every open spot, closest first.
import { lineform, LineformError } from "@lineform/sdk";
import { PullToRefresh, Sheet } from "@lineform/ui";
import { ChevronDown, LocateFixed, MapPin, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNav } from "../App";
import { Crouton, Wrap } from "../art";
import { useEtTu, withIntel, type Listed, type Store } from "../data";
import { findWraps, here, howFar, suggest, walkMinutes, type Found, type Spot, type Suggestion } from "../places";
import { Button, first, minutes, names, Nothing, openLink, Score, TOP } from "../ui";

/** The search and its last answer, kept while you move around the app. */
export function useFinder(store: Store) {
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string; denied?: boolean } | null>(null);
  const turn = useRef(0);
  const { prefs, setPrefs, ready, last, remember } = store;

  const run = useCallback(async (where: () => Promise<Spot>, label: string) => {
    const mine = ++turn.current;
    setLooking(label);
    setProblem(null);
    try {
      const at = await where();
      if (mine === turn.current) setLooking(at.label);
      const next = await findWraps(at);
      if (mine === turn.current) {
        setFound(next);
        remember(next);
      }
      return at;
    } catch (e) {
      if (mine !== turn.current) return null;
      const code = e instanceof LineformError ? e.code : "";
      if (code === "permission_denied") setProblem({ text: "Location is off for this app. Type a place instead, or turn it on in Settings.", denied: true });
      else if (code === "location_unavailable" || code === "timeout") setProblem({ text: "Couldn't tell where you are. Try again, or type a place.", denied: true });
      else setProblem({ text: e instanceof Error && !/fetch|abort|load failed|timed? ?out/i.test(`${e.name} ${e.message}`) ? e.message : "The map didn't answer. Check your connection and try again." });
      return null;
    } finally {
      if (mine === turn.current) setLooking(null);
    }
  }, [remember]);

  const nearMe = useCallback(async () => {
    if (await run(here, "you")) setPrefs({ ...prefs, mode: "here" });
  }, [run, prefs, setPrefs]);
  const nearSpot = useCallback(
    (spot: Spot) => {
      setPrefs({ mode: "spot", spot, recent: [spot, ...(prefs.recent ?? []).filter((r) => r.label !== spot.label)].slice(0, 5) });
      return run(async () => spot, spot.label);
    },
    [run, prefs, setPrefs],
  );
  const again = useCallback(async () => {
    if (prefs.mode === "spot" && prefs.spot) await run(async () => prefs.spot!, prefs.spot.label);
    else await run(here, "you");
  }, [run, prefs]);

  // Opening the app is the question, so answer it, once you've said where to look.
  const started = useRef(false);
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    if (!prefs.mode) return;
    // Lately enough to trust: show the last answer at once (minus what's closed since) and check again behind it.
    const age = last ? Math.round((Date.now() - last.when) / 60_000) : Infinity;
    if (last && age < 45) {
      const open = last.open.map((p) => (p.closesIn === null ? p : { ...p, closesIn: p.closesIn - age })).filter((p) => p.closesIn === null || p.closesIn > 0);
      setFound({ ...last, open });
    }
    void again();
  }, [ready, prefs.mode, last, again]);
  // Coming back after a while: what was open may not be.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible" && found && Date.now() - found.when > 10 * 60_000) void again();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [found, again]);

  return { found, looking, problem, nearMe, nearSpot, again };
}
export type Finder = ReturnType<typeof useFinder>;

export function Find() {
  const store = useEtTu();
  const { finder } = useNav();
  const [choosing, setChoosing] = useState(false);
  const { found, looking, problem } = finder;
  const me = store.person(store.me);
  if (!store.ready) return null;

  const fresh = !store.prefs.mode && !found && !looking;
  const label = (looking === "you" && found ? found.at.label : looking) ?? found?.at.label ?? (store.prefs.mode === "spot" ? store.prefs.spot?.label : "you") ?? "you";
  const lists = found && withIntel(found, store.known);
  // Checking the same area again: keep the list up. A new area starts clean.
  const settled = !!found && (looking === "you" || looking === found.at.label || (!looking && !!problem && !problem.denied));

  return (
    <div className="flex h-full flex-col">
      {fresh ? (
        <div className="flex h-full flex-col justify-end px-6 pb-14" style={{ paddingTop: TOP }}>
          <div className="flex flex-1 items-center justify-center">
            <Wrap size={190} mood={problem ? 0.3 : 0.8} look={me.look} blinks />
          </div>
          <h1 className="font-fat text-[40px] leading-[1.02] text-balance">Find a chicken Caesar wrap that’s open right now</h1>
          {problem && <p role="alert" className="mt-3 text-[16px] font-semibold text-tomato">{problem.text}</p>}
          <Button className="mt-6 w-full" onClick={() => void finder.nearMe()}>
            <LocateFixed size={19} strokeWidth={2.6} /> Look near me
          </Button>
          <Button kind="soft" className="mt-2 w-full" onClick={() => setChoosing(true)}>
            <Search size={19} strokeWidth={2.6} /> Type a place
          </Button>
        </div>
      ) : (
        <>
          <header className="shrink-0 px-5 pb-3" style={{ paddingTop: TOP, paddingRight: "calc(20px + var(--lineform-capsule-width, 0px))" }}>
            <h1 className="font-fat text-[27px] leading-[1.12]">
              {looking && !settled ? "Looking near" : "Open now near"}{" "}
              <button onClick={() => setChoosing(true)} className="inline-flex max-w-full items-center gap-1 border-b-[3px] border-ink/30 text-left active:opacity-60">
                <span className="truncate">{label}</span>
                <ChevronDown size={21} strokeWidth={3.2} className="shrink-0" />
              </button>
            </h1>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <PullToRefresh onRefresh={finder.again}>
              <div className="min-h-full px-5 pb-14 pt-1">
                {looking && !(found && settled) ? (
                  <Looking />
                ) : problem && !(found && settled) ? (
                  <Nothing mood={0.3} look={me.look} title="No luck" text={problem.text}>
                    <Button onClick={() => void finder.again()}>Try again</Button>
                    <Button kind="soft" onClick={() => setChoosing(true)}>Type a place</Button>
                  </Nothing>
                ) : (
                  lists && <Trail lists={lists} found={found!} onMove={() => setChoosing(true)} />
                )}
              </div>
            </PullToRefresh>
          </div>
        </>
      )}
      <Sheet open={choosing} onClose={() => setChoosing(false)} detents={[0.84]} label="Where to look">
        <Where
          onHere={() => {
            setChoosing(false);
            void finder.nearMe();
          }}
          onSpot={(s) => {
            setChoosing(false);
            void finder.nearSpot(s);
          }}
        />
      </Sheet>
    </div>
  );
}

function Looking() {
  const { me, person } = useEtTu();
  return (
    <div role="status" aria-label="Looking for open wraps" className="flex flex-col items-center pt-16">
      <Wrap size={120} mood={0.7} look={person(me).look} style={{ animation: "waddle 520ms ease-in-out infinite", transformOrigin: "50% 100%" }} />
      <p className="mt-6 text-[16px] font-semibold text-ink/75">Checking who’s open</p>
    </div>
  );
}

/** One stretch of dressing: from the top of its row to the bottom, swaying to one side. */
function Drizzle({ sway, last }: { sway: number; last?: boolean }) {
  const d = last ? "M30 0 C30 20 30 24 30 40" : `M30 0 C30 26 ${30 + sway} 26 ${30 + sway} 50 C${30 + sway} 76 30 74 30 100`;
  return (
    <svg aria-hidden className="pointer-events-none absolute left-0 top-0 h-[calc(100%+1px)] w-[60px]" viewBox="0 0 60 100" preserveAspectRatio="none">
      <path d={d} fill="none" stroke="#fffbea" strokeWidth="11" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Trail({ lists, found, onMove }: { lists: ReturnType<typeof withIntel>; found: Found; onMove: () => void }) {
  const { me, person } = useEtTu();
  const [more, setMore] = useState(false);
  const { likely, maybe, unknown } = lists;
  const extra = [...maybe, ...unknown].sort((a, b) => a.meters - b.meters);
  const shown = more ? [...likely, ...extra].sort((a, b) => a.meters - b.meters) : likely;

  if (!likely.length && !more) {
    return (
      <Nothing mood={0.25} look={person(me).look} title="Nothing we’re sure is open" text={extra.length ? `${extra.length} ${extra.length === 1 ? "place" : "places"} nearby might do one, but we can’t vouch for the menu or the hours.` : "No likely spots within 10 miles. Try somewhere else."}>
        {extra.length > 0 && <Button onClick={() => setMore(true)}>Show me anyway</Button>}
        <Button kind="soft" onClick={onMove}>Look somewhere else</Button>
      </Nothing>
    );
  }
  return (
    <>
      {found.holiday && <p className="mb-2 rounded-[14px] bg-parm px-4 py-3 text-[15px] font-semibold leading-snug">It’s a holiday, so posted hours may be wrong. Call before you walk.</p>}
      <div className="relative flex h-[66px] items-start">
        <Drizzle sway={0} />
        <div className="relative grid w-[60px] place-items-center"><Wrap size={40} look={person(me).look} mood={0.75} /></div>
      </div>
      <ol>
        {shown.map((p, i) => <Stop key={p.id} place={p} big={i === 0} sway={i % 2 ? -17 : 17} last={i === shown.length - 1} />)}
      </ol>
      {extra.length > 0 && (
        <Button kind="soft" className="mt-5 w-full" onClick={() => setMore(!more)}>
          {more ? "Hide the maybes" : `Show ${extra.length} more ${extra.length === 1 ? "maybe" : "maybes"}`}
        </Button>
      )}
      <p className="mt-4 text-center text-[13px] text-ink/65">{found.source === "google" ? "Places from Google Maps" : "Places and hours © OpenStreetMap contributors"}</p>
    </>
  );
}

/** Will it still be open when you get there? */
export function closing(p: Listed): { text: string; urgent: boolean } {
  if (p.open === null) return { text: "Hours not listed, call first", urgent: true };
  if (p.closesIn === null) return { text: "Open all day", urgent: false };
  if (p.closesIn <= walkMinutes(p.meters)) return { text: `Closes in ${p.closesIn} min, you’d miss it on foot`, urgent: true };
  if (p.closesIn <= 60) return { text: `Closes in ${p.closesIn} min`, urgent: true };
  return { text: `Open until ${minutes(Math.max(60, p.closesIn))}`, urgent: false };
}

function Stop({ place: p, big, sway, last }: { place: Listed; big: boolean; sway: number; last: boolean }) {
  const { open } = useNav();
  const c = closing(p);
  const show = () => open({ kind: "place", place: p, listed: p });
  const who = p.known.people;
  return (
    <li className="relative flex">
      <Drizzle sway={sway} last={last} />
      <button onClick={show} className={`relative flex w-full items-start text-left active:opacity-70 ${big ? "pb-[74px] pt-1" : "pb-6 pt-1"}`}>
        <span className="grid w-[60px] shrink-0 place-items-center pt-0.5">
          {p.odds === 3 ? <Wrap size={big ? 38 : 28} mood={p.known.average ? p.known.average / 5 : 0.8} /> : <Crouton size={big ? 32 : 25} soft={p.odds === 1 || p.open === null} />}
        </span>
        <span className="min-w-0 flex-1 pl-2">
          <span className="flex items-baseline gap-2">
            <span className={`min-w-0 flex-1 font-fat leading-[1.1] ${big ? "text-[29px]" : "truncate text-[20px]"}`}>{p.name}</span>
            {p.known.average != null && <Score value={p.known.average} size={big ? 25 : 20} />}
          </span>
          <span className="mt-1 block text-[15.5px] font-semibold">{howFar(p.meters)}</span>
          <span className={`block text-[15px] ${c.urgent ? "font-semibold text-tomato" : "text-ink/75"}`}>{c.text}</span>
          <span className="block text-[15px] text-ink/75">{who.length ? `${names(who.map(first))} had one here` : p.why}</span>
        </span>
      </button>
      {big && (
        <span className="absolute bottom-6 left-[68px] right-0 flex gap-2">
          <Button className="h-11! flex-1" onClick={() => openLink(p.maps)}><MapPin size={17} strokeWidth={2.6} /> Maps</Button>
          {(p.order ?? p.menu ?? p.website) && <Button kind="soft" className="h-11! flex-1" onClick={() => openLink((p.order ?? p.menu ?? p.website)!)}>{p.order ? "Order" : p.menu ? "Menu" : "Website"}</Button>}
        </span>
      )}
    </li>
  );
}

function Where({ onHere, onSpot }: { onHere: () => void; onSpot: (s: Spot) => void }) {
  const { prefs } = useEtTu();
  const { finder } = useNav();
  const [text, setText] = useState("");
  const [hits, setHits] = useState<Suggestion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const near = finder.found?.at;
  useEffect(() => {
    const q = text.trim();
    if (q.length < 2) return setHits(null);
    let live = true;
    const t = setTimeout(() => {
      suggest(q, near).then((h) => live && (setHits(h), setFailed(false)), () => live && setFailed(true));
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, near]);
  const pick = (s: Spot) => {
    lineform.haptics.selection();
    onSpot({ label: s.label, lat: s.lat, lon: s.lon });
  };
  return (
    <div className="px-5 pb-8 pt-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (hits?.[0]) pick(hits[0]);
        }}
        className="flex h-[52px] items-center gap-3 rounded-[16px] bg-ink/8 px-4"
      >
        <Search size={20} strokeWidth={2.6} className="shrink-0" />
        <input value={text} onChange={(e) => setText(e.target.value)} enterKeyHint="search" autoComplete="off" autoCorrect="off" aria-label="Neighborhood, address or city" placeholder="Neighborhood, address or city" className="h-full min-w-0 flex-1 bg-transparent text-[17px] font-semibold outline-none placeholder:font-medium placeholder:text-ink/60" />
      </form>
      <button onClick={onHere} className="mt-3 flex h-14 w-full items-center gap-3.5 text-left text-[17px] font-bold text-leaf active:opacity-60">
        <LocateFixed size={22} strokeWidth={2.6} /> Use my location
      </button>
      {failed && <p className="py-3 text-[15px] font-semibold text-tomato">Suggestions aren’t loading. Check your connection.</p>}
      {hits?.length === 0 && <p className="py-3 text-[16px] text-ink/75">No place called “{text.trim()}”.</p>}
      <ul>
        {(hits ?? (prefs.recent ?? []).map((r) => ({ ...r, detail: "" }))).map((h, i) => (
          <li key={`${h.label}${i}`}>
            <button onClick={() => pick(h)} className="flex min-h-14 w-full items-center gap-3.5 border-t border-ink/10 py-2 text-left active:opacity-60">
              <MapPin size={22} strokeWidth={2.2} className="shrink-0 text-ink/55" />
              <span className="min-w-0">
                <span className="block truncate text-[17px] font-semibold">{h.label}</span>
                {h.detail && <span className="block truncate text-[14.5px] text-ink/70">{h.detail}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
