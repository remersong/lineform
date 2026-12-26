// One show or movie. For shows, episodes are the backbone: what's next (with one tap to check it off), how far
// through you are, and every season's episodes with their stills, air dates and summaries. Checking one far ahead
// offers to mark the ones before it, so starting mid-show is one move.
import { lineform, type Doc } from "@lineform/sdk";
import { Screen, Scroll, Segmented, Sheet, Stepper, useNavigator, useToast } from "@lineform/ui";
import { CalendarClock, ChevronLeft, Clock, PartyPopper, Star } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as Pointer } from "react";
import { useMarquee } from "../App";
import {
  aired,
  currentId,
  airLabel,
  epKey,
  epLabel,
  isKnown,
  lastSeenLabel,
  logWatch,
  moveTo,
  progressOf,
  rate,
  giveUp,
  LISTS,
  ratingOf,
  RATINGS,
  reaction,
  shelfOf,
  type Shelf,
  removeEntry,
  setPosition,
  setSeen,
  today,
  updateEntry,
  useEpisodes,
  useInfo,
  whenLabel,
  years,
  type Entry,
  type Episode,
  type Info,
  type Progress,
  type Watch,
} from "../data";
import { Bar, Check, GoldButton, Poster, RatingIcon, ratingColor, Ring } from "../ui";
import { Extras } from "./Details";

export function TitleScreen({ id }: { id: string }) {
  const { entries, watches } = useMarquee();
  const entry = entries.items?.find((e) => e.id === currentId(id));
  if (!entry) return <Gone />;
  return <Title entry={entry} history={(watches.items ?? []).filter((w) => w.imdbId === entry.imdbId)} />;
}

function Gone() {
  const nav = useNavigator();
  return (
    <div className="p-6" style={{ paddingTop: "max(16px, var(--lineform-capsule-height, 0px))" }}>
      <BackButton onClick={nav.pop} />
      <p className="mt-6 text-muted">This isn't on your list any more.</p>
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button aria-label="Back" onClick={onClick} className="grid size-10 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md active:bg-black/60">
      <ChevronLeft size={22} strokeWidth={2.6} />
    </button>
  );
}

const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) =>
  new Date(`${d}T12:00`).toLocaleDateString(undefined, opts);

const NO_EPISODES: Episode[] = [];

function Title({ entry: e, history }: { entry: Doc<Entry>; history: Doc<Watch>[] }) {
  const nav = useNavigator();
  const toast = useToast();
  const { watches, openSearch } = useMarquee();
  const { info, error } = useInfo(e.imdbId);
  const known = isKnown(e);
  const loaded = useEpisodes(info);
  // Nothing to look up (or the lookup failed): the show still keeps where you're up to, just without episode names.
  const episodes = loaded ?? (!known || (error && !info) ? NO_EPISODES : null);
  const series = e.kind === "series";
  const p = useMemo(() => progressOf(e, episodes), [e, episodes]);
  const [moreText, setMoreText] = useState(false);
  const [picking, setPicking] = useState<Episode | "log" | null>(null);
  const [placing, setPlacing] = useState(false);
  const undoable = (work: Promise<() => Promise<unknown>>, text: string) => {
    lineform.haptics.notification("success");
    work.catch((x: Error) => toast(x.message));
    toast(text, { action: { label: "Undo", onAction: () => void work.then((undo) => undo()) } });
  };
  const patch = (p: Partial<Entry>) => run(() => updateEntry(e, p));
  const imdb = info?.imdbRating ?? e.imdbRating;

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) toast(done);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  /**
   * Check an episode off (or back on). Instant, with Undo in the toast. Checking one far ahead marks just that one
   * and offers, in the same toast, to mark the earlier ones too: no dialog in the way.
   */
  const toggle = (ep: Episode, date = today()) => {
    if (!episodes) return;
    if (p.seen.has(epKey(ep.season, ep.number))) {
      lineform.haptics.selection();
      void setSeen(e, episodes, [ep], false, { watches: watches.items ?? [] }).catch((x: Error) => toast(x.message));
      return;
    }
    lineform.haptics.impact("light");
    const at = episodes.indexOf(ep);
    const before = episodes.slice(0, at).filter((x) => aired(x) && !p.seen.has(epKey(x.season, x.number)));
    const done = setSeen(e, episodes, [ep], true, { date, diary: ep });
    done.catch((x: Error) => toast(x.message));
    const label = date === today() ? `${epLabel(ep)} watched` : `${epLabel(ep)} logged for ${whenLabel(date)}`;
    if (before.length) {
      toast(label, {
        duration: 6000,
        action: {
          label: before.length === 1 ? "Also the one before" : `Also the ${before.length} before`,
          // Based on the entry before this check, plus this episode and the ones before it.
          onAction: () => void done.then(() => setSeen(e, episodes, [...before, ep], true)).catch((x: Error) => toast(x.message)),
        },
      });
    } else {
      toast(label, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
    }
  };

  const remove = () => {
    nav.pop();
    const done = removeEntry(e);
    toast(`Removed ${e.title}`, { duration: 6000, action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
  };

  const facts = [series ? "Show" : "Movie", years(info?.year ?? e.year), series && info?.totalSeasons ? `${info.totalSeasons} season${info.totalSeasons > 1 ? "s" : ""}` : info?.runtime].filter(Boolean);
  const lists = <Segmented<Shelf> label="List" value={shelfOf(e)} onChange={(l) => void run(() => moveTo(e, l))} options={LISTS.map((l) => ({ value: l.id, label: l.label }))} />;
  const done = e.list === "watched";
  // Watched without episodes checked off: what you thought is the point, so the episode list waits behind a button.
  const quiet = done && !p.tracking;
  const [listed, setListed] = useState(false);
  const finished = series && p.caughtUp && info?.status === "Ended";

  const opinion = <Rating e={e} highlight={!!finished && !ratingOf(e)} onRate={(n) => run(() => rate(e, n))} onGiveUp={(on) => run(() => giveUp(e, on))} />;

  return (
    <Screen>
      <Scroll>
        {/* The poster, blurred, is the page's backdrop: every title gets its own color. */}
        <div className="relative overflow-hidden">
          {e.poster && <img src={e.poster} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-55 blur-2xl" />}
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-bg/40 to-bg" />
          <div className="relative px-5 pb-5" style={{ paddingTop: "max(14px, var(--lineform-capsule-height, 0px))" }}>
            <BackButton onClick={nav.pop} />
            <div className="mt-4 flex items-end gap-4">
              <Poster src={info?.poster ?? e.poster} title={e.title} width={118} className="shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]" />
              <div className="min-w-0 pb-1">
                <h1 className="text-[26px] leading-tight font-bold tracking-tight">{e.title}</h1>
                <p className="mt-1 text-[14px] text-white/70">{facts.join(", ")}</p>
                {imdb && (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-black/35 px-2 py-1 text-[14px] font-bold backdrop-blur">
                    <Star size={14} fill="#f5c518" color="#f5c518" /> {imdb}
                    <span className="font-medium text-white/60">IMDb</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6 px-5 pb-[max(28px,env(safe-area-inset-bottom))]">
          {(!known || e.check) && (
            <section className="rounded-[22px] bg-card p-4">
              <p className="text-[17px] font-bold">{known ? "Is this the right one?" : `Which ${series ? "show" : "movie"} is this?`}</p>
              <p className="mt-1 text-[15px] leading-snug text-white/70">
                {known ? `More than one goes by this name${e.year ? `, and this is from ${e.year.slice(0, 4)}` : ""}.` : "It's on your list by name only. Find it to get its picture, rating and episodes."}
              </p>
              <div className="mt-3 flex gap-2">
                {known && <button onClick={() => patch({ check: false })} className="h-12 flex-1 rounded-xl bg-gold text-[16px] font-bold text-black">Yes</button>}
                <button onClick={() => openSearch({ q: (e.aka ?? e.title).replace(/ \(.*\)$/, ""), fix: e })} className={`h-12 flex-1 rounded-xl text-[16px] font-bold ${known ? "bg-raise" : "bg-gold text-black"}`}>
                  {known ? "Find another" : "Find it"}
                </button>
              </div>
            </section>
          )}
          {(info?.genre || info?.network) && <p className="text-[14px] text-muted">{[info.genre, info.network, series && info.status === "Ended" ? "Ended" : null].filter(Boolean).join(", ")}</p>}
          {info?.plot && (
            <button onClick={() => setMoreText(!moreText)} className={`block text-left text-[15.5px] leading-relaxed text-white/85 ${moreText ? "" : "line-clamp-3"}`}>
              {info.plot}
            </button>
          )}
          {error && !info && known && <p className="text-[14px] text-muted">{error}</p>}

          {series ? (
            <>
              {!quiet && (
                <NextUp e={e} p={p} info={info} episodes={episodes} finished={!!finished} onCheck={(ep) => toggle(ep)} onOtherDay={(ep) => setPicking(ep)} onLog={() => setPicking("log")} onPlace={() => setPlacing(true)} />
              )}
              {lists}
              <Extras e={e} />
              {done && opinion}
              {quiet && (
                <div>
                  <DateLine e={e} onPick={() => setPicking("log")} />
                  {!listed && !!episodes?.length && (
                    <button onClick={() => setListed(true)} className="mt-1 h-11 px-1 text-[14px] font-semibold text-gold active:opacity-60">
                      Show all {episodes.length} episodes
                    </button>
                  )}
                </div>
              )}
              {(!quiet || listed) && episodes && episodes.length > 0 && <Episodes e={e} episodes={episodes} p={p} onToggle={toggle} />}
              {known && episodes?.length === 0 && <p className="text-[14px] text-muted">No episode list for this show yet.</p>}
            </>
          ) : (
            <>
              <div className="space-y-2">
                <GoldButton
                  onClick={() => {
                    lineform.haptics.notification("success");
                    const done = logWatch(e, today());
                    toast("Logged for today", { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
                  }}
                >
                  Watched it today
                </GoldButton>
                <DateLine e={e} onPick={() => setPicking("log")} />
              </div>
              {lists}
              <Extras e={e} />
              {done && opinion}
            </>
          )}

          {!done && opinion}

          {history.length > 0 && (
            <section>
              <h2 className="pb-2.5 text-[15px] font-semibold text-muted">Your diary</h2>
              <ul className="rounded-[20px] bg-card px-4">
                {history.slice(0, 10).map((w) => (
                  <li key={w.id} className="flex items-baseline justify-between gap-3 border-b border-white/[0.06] py-2.5 text-[15px] last:border-0">
                    <span className="shrink-0">{fmtDate(w.date, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
                    {w.season && w.episode && (
                      <span className="truncate text-right text-[13.5px] text-muted">
                        {epLabel({ season: w.season, number: w.episode })}
                        {w.episodeName ? ` · ${w.episodeName}` : ""}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {history.length > 10 && <p className="pt-2 text-center text-[13px] text-muted">and {history.length - 10} more in your diary</p>}
            </section>
          )}

          <button onClick={remove} className="w-full py-2 text-[15px] font-semibold text-red-400">
            Remove from Marquee
          </button>
        </div>
      </Scroll>
      <Place
        open={placing}
        e={e}
        episodes={episodes ?? NO_EPISODES}
        onClose={() => setPlacing(false)}
        onPick={(season, number, date) => {
          setPlacing(false);
          undoable(setPosition(e, episodes ?? NO_EPISODES, season, number, date), `Up to ${epLabel({ season, number })}`);
        }}
      />
      <PickDay
        open={picking !== null}
        title={picking && picking !== "log" ? `When did you watch ${epLabel(picking)}?` : "When did you watch it?"}
        onClose={() => setPicking(null)}
        onPick={(d) => {
          const what = picking;
          setPicking(null);
          if (what && what !== "log") toggle(what, d);
          else {
            const done = logWatch(e, d);
            toast(`Logged for ${whenLabel(d)}`, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
          }
        }}
      />
    </Screen>
  );
}

function DateLine({ e, onPick }: { e: Entry; onPick: () => void }) {
  return (
    <div className="flex items-center justify-between px-1 text-[14px]">
      <span className="text-muted">{e.kind === "series" && lastSeenLabel(e) ? `${lastSeenLabel(e)}. ` : ""}{e.lastWatched ? `Last watched ${whenLabel(e.lastWatched)}` : e.list === "watched" ? "No date noted" : "Not watched yet"}</span>
      <button onClick={onPick} className="font-semibold text-gold">
        Another day
      </button>
    </div>
  );
}

/** The card at the top of a show: the next episode (one tap to check it off), caught up, finished, or how to start. */
function NextUp(props: {
  e: Doc<Entry>;
  p: Progress;
  info: Info | null;
  episodes: Episode[] | null;
  finished: boolean;
  onCheck: (ep: Episode) => void;
  onOtherDay: (ep: Episode) => void;
  onLog: () => void;
  onPlace: () => void;
}) {
  const { e, p, info, episodes, finished, onCheck, onOtherDay, onLog, onPlace } = props;
  const toast = useToast();
  if (!episodes) return <div className="h-[132px] animate-pulse rounded-[22px] bg-card" />;

  if (finished) {
    return (
      <section className="rounded-[22px] bg-gradient-to-br from-gold/25 to-card p-4">
        <p className="flex items-center gap-2 text-[17px] font-bold"><PartyPopper size={19} className="text-gold" /> You've seen every episode</p>
        <p className="mt-1 text-[14px] text-white/70">{e.list === "watched" ? "It's on your Watched list." : "Move it to Watched, and say what you thought below."}</p>
        {e.list !== "watched" && (
          <button onClick={() => moveTo(e, "watched").then(() => toast("Moved to Watched"), (x: Error) => toast(x.message))} className="mt-3 h-11 rounded-xl bg-gold px-4 text-[15px] font-bold text-black">
            Move to Watched
          </button>
        )}
      </section>
    );
  }

  if (p.caughtUp) {
    const up = p.upcoming;
    const when = up?.airdate ? airLabel(up.airdate) : null;
    return (
      <section className="rounded-[22px] bg-card p-4">
        <div className="flex items-center gap-3">
          <Ring value={1} size={40}><span className="text-gold">✓</span></Ring>
          <div>
            <p className="text-[17px] font-bold">All caught up</p>
            <p className="text-[14px] text-muted">
              {up ? `${epLabel(up)} ${when ? `airs ${when}` : up.airdate ? `airs ${fmtDate(up.airdate)}` : "is coming"}` : info?.status === "Running" ? "No date for the next episode yet" : "Waiting on news of a new season"}
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (p.next) {
    const ep = p.next;
    return (
      <section className="overflow-hidden rounded-[22px] bg-card">
        {ep.image && (
          <div className="relative">
            <img src={ep.image} alt="" className="aspect-video w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-card via-card/10 to-transparent" />
          </div>
        )}
        <div className={`flex items-center gap-3 px-4 pb-4 ${ep.image ? "-mt-6 relative" : "pt-4"}`}>
          <div className="min-w-0 flex-1">
            <p className="text-[19px] leading-tight font-bold">{ep.name}</p>
            <p className="mt-1 text-[14px] text-muted">
              <span className="font-semibold text-gold">Up next</span> · {epLabel(ep)}
              {ep.runtime ? ` · ${ep.runtime} min` : ""}
              {ep.airdate ? ` · ${fmtDate(ep.airdate)}` : ""}
            </p>
          </div>
          <Check on={false} size={48} label={`Mark ${epLabel(ep)} watched`} onClick={() => onCheck(ep)} />
        </div>
        <div className="flex items-center gap-3 border-t border-white/[0.06] px-4 py-3">
          <Bar value={p.airedCount ? p.seenCount / p.airedCount : 0} className="flex-1" />
          <span className="text-[13px] text-muted">{p.seenCount} of {p.airedCount}</span>
          <button onClick={() => onOtherDay(ep)} className="text-[13px] font-semibold text-gold">Another day</button>
        </div>
      </section>
    );
  }

  // Not tracking episodes yet: tracking is optional; the show keeps last-watched dates either way.
  const last = lastSeenLabel(e);
  return (
    <section className="rounded-[22px] bg-card p-4">
      <p className="text-[19px] font-bold">{last ? `Up to ${last}` : "Where are you up to?"}</p>
      <p className="mt-1 text-[15px] leading-snug text-muted">
        {e.lastWatched ? `Last watched ${whenLabel(e.lastWatched)}.` : "Pick the last episode you watched and Marquee will know what's next."}
      </p>
      <div className="mt-3 flex gap-2">
        <button onClick={onPlace} className={`h-12 flex-1 rounded-xl text-[16px] font-bold bg-gold text-black`}>
          {last ? "Change episode" : "Pick the episode"}
        </button>
        <button onClick={onLog} className="h-12 flex-1 rounded-xl bg-raise text-[16px] font-semibold">
          <CalendarClock size={17} className="mr-1.5 inline -translate-y-px" />
          Just the date
        </button>
      </div>
    </section>
  );
}

/** "I'm on season 2, episode 5, last night." Starts from where you are; a season only goes as far as it really does. */
function Place({ open, ...rest }: { open: boolean; e: Entry; episodes: Episode[]; onClose: () => void; onPick: (season: number, episode: number, date: string) => void }) {
  return (
    <Sheet open={open} onClose={rest.onClose} detents={[0.66]} label="Where you're up to">
      <PlaceForm {...rest} />
    </Sheet>
  );
}
function PlaceForm({ e, episodes, onPick }: { e: Entry; episodes: Episode[]; onPick: (season: number, episode: number, date: string) => void }) {
  const out = episodes.filter(aired);
  const from = lastSeenLabel(e)?.match(/^S(\d+) E(\d+)$/);
  const [season, setSeason] = useState(Number(from?.[1] ?? e.at?.season ?? 1));
  const [episode, setEpisode] = useState(Number(from?.[2] ?? e.at?.episode ?? 1));
  const [date, setDate] = useState(today());
  const seasons = out.length ? Math.max(...out.map((x) => x.season)) : 60;
  const last = (s: number) => Math.max(1, ...out.filter((x) => x.season === s).map((x) => x.number));
  const name = out.find((x) => x.season === season && x.number === episode)?.name;
  return (
    <div className="flex h-full flex-col gap-4 px-5 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">
      <div>
        <h2 className="text-[21px] font-bold">Last episode you watched</h2>
        <p className="mt-0.5 h-6 truncate text-[16px] text-muted">{name ?? ""}</p>
      </div>
      <ul className="rounded-[20px] bg-raise px-4 text-[17px]">
        <li className="flex h-16 items-center border-b border-white/[0.06]">
          <span className="flex-1">Season</span>
          <span className="w-12 text-center text-[22px] font-bold tabular-nums">{season}</span>
          <Stepper label="Season" min={1} max={seasons} value={season} onChange={(s) => (setSeason(s), out.length > 0 && setEpisode(Math.min(episode, last(s))))} />
        </li>
        <li className="flex h-16 items-center border-b border-white/[0.06]">
          <span className="flex-1">Episode</span>
          <span className="w-12 text-center text-[22px] font-bold tabular-nums">{episode}</span>
          <Stepper label="Episode" min={1} max={out.length ? last(season) : 200} value={episode} onChange={setEpisode} />
        </li>
        <li className="flex h-16 items-center">
          <span className="flex-1">Date</span>
          <input aria-label="Date watched" type="date" value={date} max={today()} onChange={(x) => setDate(x.target.value)} className="h-11 bg-transparent text-right text-[17px] font-semibold text-ink outline-none" />
        </li>
      </ul>
      <GoldButton disabled={!date} onClick={() => onPick(season, episode, date)}>Save</GoldButton>
      <p className="text-center text-[14px] text-muted">Everything before it counts as watched.</p>
    </div>
  );
}

/** Seasons as a scrubber with their own progress, and the chosen season's episodes. */
type Paint = { from: number; to: number; mark: boolean };

/**
 * Drag along the checks to mark (or unmark) a run of episodes, like sliding across photos to select them in Photos.
 * The first check decides: start on an unwatched episode to mark, on a watched one to unmark. The run always goes
 * from where you started to where your finger is, so sliding back shrinks it. Each episode crossed ticks; nothing
 * saves until you let go. Near the top or bottom edge the page scrolls along. Only the check column starts a drag,
 * so scrolling the list anywhere else works as usual, and a plain tap still toggles one episode.
 */
function useDragMark(list: Episode[], p: Progress, commit: (eps: Episode[], mark: boolean) => void) {
  const [paint, setPaint] = useState<Paint | null>(null);
  const drag = useRef<{ id: number; from: number; to: number; mark: boolean; y0: number; x: number; y: number; active: boolean; raf: number; scroller: HTMLElement | null } | null>(null);
  const justDragged = useRef(false);

  const rowAt = (x: number, y: number) => {
    // Held at (or past) the edge while the list scrolls: keep picking up the episode that's sliding under the edge.
    const r = drag.current?.scroller?.getBoundingClientRect();
    if (r) y = Math.min(Math.max(y, r.top + 4), r.bottom - 4);
    const el = document.elementFromPoint(x, y)?.closest("[data-row]");
    return el ? Number(el.getAttribute("data-row")) : null;
  };
  const follow = () => {
    const d = drag.current;
    if (!d) return;
    const i = rowAt(d.x, d.y);
    if (i !== null && i !== d.to) {
      d.to = i;
      lineform.haptics.selection();
      setPaint({ from: d.from, to: i, mark: d.mark });
    }
  };
  // Scroll along when the finger sits near the top or bottom edge, faster the closer it gets.
  const tick = () => {
    const d = drag.current;
    if (!d?.active) return;
    if (d.scroller) {
      const r = d.scroller.getBoundingClientRect();
      const edge = 80;
      // Only once the finger has moved toward that edge: starting near the top shouldn't scroll by itself.
      const up = d.y < r.top + edge && d.y < d.y0 - 12;
      const down = d.y > r.bottom - edge && d.y > d.y0 + 12;
      const speed = up ? -(r.top + edge - d.y) : down ? d.y - (r.bottom - edge) : 0;
      if (speed) {
        d.scroller.scrollTop += Math.max(-18, Math.min(18, speed / 4));
        follow();
      }
    }
    d.raf = requestAnimationFrame(tick);
  };

  const finish = (save: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    if (!d.active) return;
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 0);
    setPaint(null);
    if (!save) return;
    const [a, b] = d.from <= d.to ? [d.from, d.to] : [d.to, d.from];
    const changes = list.slice(a, b + 1).filter((x) => aired(x) && p.seen.has(epKey(x.season, x.number)) !== d.mark);
    if (changes.length) commit(changes, d.mark);
  };

  const handlers = (index: number) => ({
    onPointerDown: (ev: React.PointerEvent<HTMLElement>) => {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      const ep = list[index]!;
      let scroller: HTMLElement | null = ev.currentTarget.parentElement;
      while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      drag.current = { id: ev.pointerId, from: index, to: index, mark: !p.seen.has(epKey(ep.season, ep.number)), y0: ev.clientY, x: ev.clientX, y: ev.clientY, active: false, raf: 0, scroller };
    },
    onPointerMove: (ev: React.PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || ev.pointerId !== d.id) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      if (!d.active) {
        if (Math.abs(ev.clientY - d.y0) < 8) return; // still a tap
        d.active = true;
        // Capture only now: capturing on press would send a plain tap's click to this wrapper, not the check.
        ev.currentTarget.setPointerCapture(ev.pointerId);
        lineform.haptics.selection();
        setPaint({ from: d.from, to: d.from, mark: d.mark });
        d.raf = requestAnimationFrame(tick);
      }
      follow();
    },
    onPointerUp: () => finish(true),
    onPointerCancel: () => finish(false),
  });

  /** What a row shows while dragging: the drag's state inside the run, its own outside. */
  const shown = (index: number, ep: Episode, seen: boolean) => {
    if (!paint || !aired(ep)) return { on: seen, inRun: false };
    const [a, b] = paint.from <= paint.to ? [paint.from, paint.to] : [paint.to, paint.from];
    const inRun = index >= a && index <= b;
    return { on: inRun ? paint.mark : seen, inRun };
  };
  return { handlers, shown, justDragged, dragging: !!paint };
}

function Episodes({ e, episodes, p, onToggle }: { e: Doc<Entry>; episodes: Episode[]; p: Progress; onToggle: (ep: Episode) => void }) {
  const seasons = useMemo(() => [...new Set(episodes.map((x) => x.season))], [episodes]);
  const start = p.next?.season ?? (p.caughtUp ? seasons.at(-1) : seasons[0]) ?? 1;
  const [season, setSeason] = useState(start);
  const [open, setOpen] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => setSeason(start), [start]);
  useEffect(() => {
    // Slide the season bar only: scrollIntoView would pull the whole page down to it.
    const bar = scroller.current;
    const on = bar?.querySelector<HTMLElement>(`[data-season="${season}"]`);
    if (bar && on) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  }, [season]);
  const list = episodes.filter((x) => x.season === season);
  const airedHere = list.filter(aired);
  const seenHere = airedHere.filter((x) => p.seen.has(epKey(x.season, x.number)));
  const allSeen = airedHere.length > 0 && seenHere.length === airedHere.length;
  const pct = p.airedCount ? p.seenCount / p.airedCount : 0;
  const toast = useToast();
  const range = (eps: Episode[]) => (eps.length === 1 ? epLabel(eps[0]!) : `S${eps[0]!.season} E${eps[0]!.number}–E${eps.at(-1)!.number}`);
  const drag = useDragMark(list, p, (eps, mark) => {
    lineform.haptics.notification("success");
    const done = setSeen(e, episodes, eps, mark);
    done.catch((x: Error) => toast(x.message));
    toast(`${mark ? "Marked" : "Unmarked"} ${range(eps)}`, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
  });

  return (
    <section>
      <div className="flex items-center gap-3 pb-3">
        <Ring value={pct} size={44}>{Math.round(pct * 100)}%</Ring>
        <div>
          <h2 className="text-[19px] font-bold">Episodes</h2>
          <p className="text-[13.5px] text-muted">{p.seenCount} of {p.airedCount} watched</p>
        </div>
      </div>

      <div ref={scroller} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-3" style={{ scrollbarWidth: "none" }}>
        {seasons.map((s) => {
          const here = episodes.filter((x) => x.season === s && aired(x));
          const done = here.filter((x) => p.seen.has(epKey(x.season, x.number))).length;
          const on = s === season;
          return (
            <button
              key={s}
              data-season={s}
              onClick={() => (lineform.haptics.selection(), setSeason(s))}
              className={`shrink-0 rounded-2xl px-4 pt-2.5 pb-2 text-left transition ${on ? "bg-ink text-bg" : "bg-card text-ink"}`}
            >
              <p className="text-[14px] font-bold whitespace-nowrap">Season {s}</p>
              <p className={`text-[12px] ${on ? "text-bg/60" : "text-muted"}`}>{here.length ? (done === here.length ? "Watched" : `${done} of ${here.length}`) : "Coming"}</p>
              <span className={`mt-1.5 block h-[3px] w-full overflow-hidden rounded-full ${on ? "bg-bg/15" : "bg-white/10"}`}>
                <span className="block h-full rounded-full bg-gold" style={{ width: `${here.length ? (done / here.length) * 100 : 0}%` }} />
              </span>
            </button>
          );
        })}
      </div>

      <ul className="overflow-hidden rounded-[22px] bg-card">
        {list.map((ep, index) => {
          const k = epKey(ep.season, ep.number);
          const { on: seen, inRun } = drag.shown(index, ep, p.seen.has(k));
          const isNext = p.next && epKey(p.next.season, p.next.number) === k;
          const out = aired(ep);
          return (
            <li key={k} data-row={index} className={`border-b border-white/[0.06] transition-colors last:border-0 ${inRun ? "bg-gold/[0.12]" : isNext ? "bg-gold/[0.07]" : ""}`}>
              <div onClick={() => setOpen(open === k ? null : k)} className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
                {ep.image ? (
                  <img src={ep.image} alt="" className={`h-[54px] w-24 shrink-0 rounded-lg object-cover ${seen ? "opacity-45" : ""}`} />
                ) : (
                  <span className="grid h-[54px] w-24 shrink-0 place-items-center rounded-lg bg-raise text-[15px] font-bold text-muted">E{ep.number}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-[15px] font-semibold ${seen ? "text-white/55" : ""}`}>
                    <span className="text-muted">{ep.number}.</span> {ep.name}
                  </p>
                  <p className="text-[12.5px] text-muted">
                    {isNext && <span className="font-bold text-gold">Up next · </span>}
                    {out ? [ep.airdate && fmtDate(ep.airdate), ep.runtime && `${ep.runtime} min`].filter(Boolean).join(" · ") : ep.airdate ? `Airs ${airLabel(ep.airdate) ?? fmtDate(ep.airdate)}` : "Not aired yet"}
                  </p>
                </div>
                {out ? (
                  // The check column is where drags start; touch-action keeps the page from scrolling under the finger.
                  <span {...drag.handlers(index)} onClick={(x) => x.stopPropagation()} className="-my-2.5 -mr-3 py-2.5 pr-3 pl-2" style={{ touchAction: "none" }}>
                    <Check on={seen} label={`${seen ? "Unmark" : "Mark"} ${epLabel(ep)} watched`} onClick={() => !drag.justDragged.current && onToggle(ep)} />
                  </span>
                ) : (
                  <span className="grid size-[34px] shrink-0 place-items-center text-white/30"><Clock size={18} /></span>
                )}
              </div>
              {open === k && ep.summary && <p className="px-4 pb-3 text-[14px] leading-relaxed text-white/75">{ep.summary}</p>}
            </li>
          );
        })}
      </ul>
      {airedHere.length > 1 && !allSeen && <p className="pt-2.5 text-center text-[12.5px] text-muted">Slide along the checks to mark several at once</p>}
      {airedHere.length > 0 && <SeasonAction e={e} season={season} allSeen={allSeen} aired={airedHere} episodes={episodes} />}
    </section>
  );
}

/** The whole season at once: instant, with Undo (no per-episode diary entries). */
function SeasonAction({ e, season, allSeen, aired: list, episodes }: { e: Doc<Entry>; season: number; allSeen: boolean; aired: Episode[]; episodes: Episode[] }) {
  const toast = useToast();
  const go = () => {
    lineform.haptics.notification("success");
    const done = setSeen(e, episodes, list, !allSeen);
    done.catch((x: Error) => toast(x.message));
    toast(allSeen ? `Season ${season} unmarked` : `Season ${season} watched`, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
  };
  return (
    <button onClick={go} className="mt-2 w-full py-2.5 text-[14px] font-semibold text-gold active:opacity-60">
      {allSeen ? `Unmark season ${season}` : `Mark season ${season} as watched`}
    </button>
  );
}

/**
 * What you thought, 1 to 10: slide along it (or tap) and the reaction changes with your finger. Tap the number you
 * gave to take it back.
 */
function Rating({ e, highlight, onRate, onGiveUp }: { e: Entry; highlight: boolean; onRate: (n: number | null) => void; onGiveUp: (on: boolean) => void }) {
  const [sliding, setSliding] = useState<number | null>(null);
  const start = useRef<number | null>(null);
  const value = sliding ?? e.score ?? 0;
  const gaveUp = e.rating === "gaveup" && sliding === null;
  const said = sliding !== null ? reaction(sliding) : ratingOf(e);
  const color = said ? ratingColor(said) : "var(--color-muted)";
  const at = (ev: Pointer<HTMLDivElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    return Math.min(10, Math.max(1, Math.ceil(((ev.clientX - r.left) / r.width) * 10)));
  };
  const move = (n: number) => {
    if (n === sliding) return;
    lineform.haptics.selection();
    setSliding(n);
  };
  return (
    <section className={highlight ? "-mx-1 rounded-[22px] bg-card p-3 ring-1 ring-gold/40" : ""}>
      <div className="flex h-9 items-center justify-between pb-1.5">
        <h2 className="text-[15px] font-semibold text-muted">What did you think?</h2>
        {said && (
          <p key={said} className="flex items-center gap-1.5 text-[16px] font-bold" style={{ color, animation: "check-pop 260ms cubic-bezier(0.3, 1.5, 0.5, 1)" }}>
            <RatingIcon rating={said} size={19} /> {RATINGS[said]}
          </p>
        )}
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Your rating"
        aria-valuemin={1}
        aria-valuemax={10}
        aria-valuenow={value || undefined}
        aria-valuetext={value ? `${value} out of 10` : "Not rated"}
        onKeyDown={(k) => {
          const by = k.key === "ArrowRight" ? 1 : k.key === "ArrowLeft" ? -1 : 0;
          if (by) onRate(Math.min(10, Math.max(1, value + by)));
        }}
        onPointerDown={(ev) => {
          ev.currentTarget.setPointerCapture(ev.pointerId);
          start.current = at(ev);
          move(at(ev));
        }}
        onPointerMove={(ev) => sliding !== null && move(at(ev))}
        onPointerUp={(ev) => {
          const n = at(ev);
          setSliding(null);
          onRate(n === e.score && n === start.current ? null : n);
        }}
        onPointerCancel={() => setSliding(null)}
        className="grid grid-cols-10 gap-1 outline-none focus-visible:ring-2 focus-visible:ring-gold"
        style={{ touchAction: "pan-y" }}
      >
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
          const on = n <= value && !gaveUp;
          return (
            <span
              key={n}
              className="grid h-12 place-items-center rounded-[10px] text-[16px] font-bold tabular-nums transition duration-150"
              style={{ background: on ? color : "var(--color-card)", color: on ? "#101014" : "var(--color-muted)", transform: n === sliding ? "translateY(-4px) scale(1.08)" : undefined }}
            >
              {n}
            </span>
          );
        })}
      </div>
      <button onClick={() => (lineform.haptics.selection(), onGiveUp(!gaveUp))} className="mt-1 -ml-1 h-10 px-1 text-[14px] font-semibold text-muted active:opacity-60">
        {gaveUp ? "Pick it back up" : "I gave up on it"}
      </button>
    </section>
  );
}

function PickDay({ open, title, onClose, onPick }: { open: boolean; title: string; onClose: () => void; onPick: (date: string) => void }) {
  const [date, setDate] = useState(today());
  return (
    <Sheet open={open} onClose={onClose} detents={[0.42]} label="Watched on">
      <div className="space-y-4 px-5 pt-2 pb-6">
        <p className="text-center text-[17px] font-semibold">{title}</p>
        <input type="date" value={date} max={today()} onChange={(x) => setDate(x.target.value)} className="block h-12 w-full rounded-2xl bg-raise px-4 text-[17px] text-ink outline-none" />
        <GoldButton onClick={() => date && onPick(date)}>Log it</GoldButton>
      </div>
    </Sheet>
  );
}
