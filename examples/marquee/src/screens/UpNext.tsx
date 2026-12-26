// Up next: your options tonight. Shows with an episode waiting come first, each with that episode's name and one tap
// to check it off (TV Time's "To Watch", without the extra taps). Shows you're caught up on wait below, with when
// the next episode airs, and come back up by themselves when it does. Shows we don't know your place in are a shelf of
// posters. Then a few things from your want-to-watch list. "Who's watching?" narrows all of it to what you share.
import { lineform, type Doc } from "@lineform/sdk";
import { Screen, Scroll, TAB_BAR_SPACE, useNavigator, useToast } from "@lineform/ui";
import { useState } from "react";
import { useMarquee } from "../App";
import {
  airLabel,
  epLabel,
  isKnown,
  lastSeenLabel,
  logWatch,
  peopleOf,
  progressOf,
  setSeen,
  today,
  useEpisodesFor,
  useInfos,
  whenLabel,
  type Entry,
  type Episode,
  type Info,
  type Progress,
} from "../data";
import { Bar, Check, Chip, Empty, GoldButton, Header, Poster } from "../ui";
import { StarterCard, useStarter } from "./Starter";
import { TitleScreen } from "./Title";

type Row = { e: Doc<Entry>; info?: Info; episodes?: Episode[]; p: Progress | null };

/** How many posters fit before "See all" takes over. */
const SHELF = 9;

export function UpNext({ onSeeAll }: { onSeeAll: () => void }) {
  const { entries, openSearch } = useMarquee();
  const nav = useNavigator();
  const toast = useToast();
  const { waiting: starter, finished } = useStarter();
  const [who, setWho] = useState<string | null>(null);
  const list = entries.items ?? [];
  const going = list.filter((e) => e.list === "watching" || e.list === "upcoming");
  const people = peopleOf(going);
  const withWho = who && people.includes(who) ? who : null;
  const all = withWho ? list.filter((e) => e.people?.includes(withWho)) : list;
  const watching = going.filter((e) => !withWho || e.people?.includes(withWho));
  const want = all.filter((e) => e.list === "want").sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  // Just a season isn't a place: there's no next episode to offer yet.
  const placed = (e: Entry) => !!e.trackEpisodes || !!e.at?.episode || Object.values(e.seen ?? {}).some((x) => x.length > 0);
  const infos = useInfos(going.filter((e) => e.kind === "series" && isKnown(e) && (placed(e) || e.list === "upcoming")).map((e) => e.imdbId));
  const episodes = useEpisodesFor(Object.values(infos).filter((i) => i.kind === "series"));
  const open = (e: Doc<Entry>) => nav.push(<TitleScreen id={e.id} />, { title: e.title });

  const rows: Row[] = watching.map((e) => {
    const eps = episodes[e.imdbId];
    return { e, info: infos[e.imdbId], episodes: eps, p: eps && placed(e) ? progressOf(e, eps) : null };
  });
  const recent = (a: Row, b: Row) => (b.e.lastWatched ?? "").localeCompare(a.e.lastWatched ?? "") || b.e.addedAt.localeCompare(a.e.addedAt);
  // Caught up: tracking and nothing aired left (or, before episodes load, what the list last knew).
  const caughtUp = (r: Row) => (r.p?.tracking ? r.p.caughtUp : r.e.list === "upcoming" || !!r.e.progress && !r.e.progress.next && r.e.progress.total > 0);
  // On the go, but with no episode or date yet: nothing to check off until you say where you are.
  const unplaced = rows.filter((r) => !caughtUp(r) && !placed(r.e) && !r.e.lastWatched).sort(recent);
  const ready = rows.filter((r) => !caughtUp(r) && !unplaced.includes(r)).sort(recent);
  const waiting = rows.filter(caughtUp).sort((a, b) => (a.p?.upcoming?.airdate ?? "9").localeCompare(b.p?.upcoming?.airdate ?? "9"));

  // One tap: the row moves on to the next episode at once; the toast can take it back.
  const check = (r: Row) => {
    if (!r.p?.next || !r.episodes) return;
    const ep = r.p.next;
    lineform.haptics.notification("success");
    const done = setSeen(r.e, r.episodes, [ep], true, { diary: ep });
    done.catch((x: Error) => toast(x.message));
    toast(`${epLabel(ep)} of ${r.e.title} watched`, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
  };
  const log = (r: Row) => {
    lineform.haptics.notification("success");
    const done = logWatch(r.e, today());
    done.catch((x: Error) => toast(x.message));
    toast(`${r.e.title} logged for today`, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
  };

  if (starter) {
    return (
      <Screen>
        <Header title="Up next" onSearch={() => openSearch()} />
        <StarterCard waiting={starter} onDone={finished} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Up next" onSearch={() => openSearch()}>
        {people.length > 0 && (
          <div role="group" aria-label="Who's watching?" className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5" style={{ scrollbarWidth: "none" }}>
            <Chip on={!withWho} onClick={() => setWho(null)}>Everything</Chip>
            {people.map((p) => (
              <Chip key={p} on={withWho === p} onClick={() => setWho(withWho === p ? null : p)}>With {p}</Chip>
            ))}
          </div>
        )}
      </Header>
      <Scroll style={{ paddingBottom: TAB_BAR_SPACE }}>
        {entries.items && going.length === 0 && (
          <Empty
            title="Nothing on the go"
            text="Shows you're watching show up here with the next episode ready to check off."
            action={<div className="mx-auto w-56"><GoldButton onClick={() => openSearch()}>Find a show</GoldButton></div>}
          />
        )}

        {ready.length > 0 && (
          <section>
            {(waiting.length > 0 || unplaced.length > 0) && <h2 className="px-5 pb-2 text-[15px] font-semibold text-muted">Ready to watch</h2>}
            <ul className="mx-4 overflow-hidden rounded-[22px] bg-card">
              {ready.map((r) => (
                <li key={r.e.id} className="border-b border-white/[0.06] last:border-0">
                  <div onClick={() => open(r.e)} className="flex cursor-pointer items-center gap-3.5 px-3.5 py-3 active:bg-raise">
                    <Poster src={r.e.poster} title={r.e.title} width={58} />
                    <ReadyText r={r} />
                    {r.p?.next ? (
                      <Check size={42} on={false} label={`Mark ${epLabel(r.p.next)} of ${r.e.title} watched`} onClick={() => check(r)} />
                    ) : r.e.kind === "series" && isKnown(r.e) && placed(r.e) && !r.episodes && !r.e.at ? (
                      <span className="size-[42px] shrink-0 animate-pulse rounded-full bg-raise" />
                    ) : (
                      <Check size={42} on={r.e.lastWatched === today()} label={`${r.e.title}: watched today`} onClick={() => (r.e.lastWatched === today() ? open(r.e) : log(r))} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {waiting.length > 0 && (
          <section className="mt-7">
            <h2 className="px-5 pb-2 text-[15px] font-semibold text-muted">Caught up</h2>
            <ul className="mx-4 overflow-hidden rounded-[22px] bg-card/60">
              {waiting.map((r) => {
                const up: { season: number; number: number; airdate: string | null } | null = r.p?.upcoming ?? r.info?.nextEpisode ?? null;
                const when = up?.airdate ? airLabel(up.airdate) : null;
                return (
                  <li key={r.e.id} className="border-b border-white/[0.06] last:border-0">
                    <button onClick={() => open(r.e)} className="flex w-full items-center gap-3.5 px-3.5 py-2.5 text-left active:bg-raise">
                      <Poster src={r.e.poster} title={r.e.title} width={40} className="opacity-80" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[16px] font-semibold text-white/85">{r.e.title}</p>
                        <p className="text-[13.5px] text-muted">
                          {up && when ? (
                            <>
                              <span className="font-semibold text-gold">New {when}</span> · {epLabel(up)}
                            </>
                          ) : r.info?.status === "Ended" ? (
                            "Ended · you've seen it all"
                          ) : (
                            r.e.notes && r.e.list === "upcoming" ? r.e.notes : "Waiting for new episodes"
                          )}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {unplaced.length > 0 && (
          <section className={ready.length || waiting.length ? "mt-7" : ""}>
            <h2 className="px-5 text-[19px] font-bold">Where did you leave off?</h2>
            <p className="px-5 pt-0.5 pb-3 text-[14px] text-muted">Pick the last episode you saw and the next one shows up here.</p>
            <div className="grid grid-cols-3 items-start gap-x-3 gap-y-4 px-4">
              {unplaced.slice(0, SHELF).map((r) => (
                <button key={r.e.id} onClick={() => open(r.e)} className="min-w-0 text-left active:opacity-80">
                  <Poster src={r.e.poster} title={r.e.title} width={112} className="!h-auto aspect-[2/3] !w-full" />
                  <p className="mt-1.5 truncate text-[13px] font-medium">{r.e.title}</p>
                  {lastSeenLabel(r.e) && <p className="text-[11.5px] text-muted">{lastSeenLabel(r.e)}</p>}
                </button>
              ))}
            </div>
            {unplaced.length > SHELF && (
              <button onClick={onSeeAll} className="mt-2 h-11 w-full text-[15px] font-semibold text-gold active:opacity-60">
                See all {watching.length} in your library
              </button>
            )}
          </section>
        )}

        {want.length > 0 && (
          <section className="mt-7">
            <h2 className="px-5 pb-2.5 text-[15px] font-semibold text-muted">From your want-to-watch list</h2>
            <div className="flex gap-3 overflow-x-auto px-5 pb-2" style={{ scrollbarWidth: "none" }}>
              {want.slice(0, 12).map((e) => (
                <button key={e.id} onClick={() => open(e)} className="w-[104px] shrink-0 text-left active:opacity-80">
                  <Poster src={e.poster} title={e.title} width={104} />
                  <p className="mt-1.5 truncate text-[13px] font-medium">{e.title}</p>
                </button>
              ))}
            </div>
          </section>
        )}
      </Scroll>
    </Screen>
  );
}

/** Title, the next episode by name, and progress (or, for shows tracked by date, when you last watched). */
function ReadyText({ r }: { r: Row }) {
  const { e, p, info } = r;
  const next = p?.next;
  const total = p ? p.airedCount : e.progress?.total ?? 0;
  const seen = p ? p.seenCount : e.progress?.seen ?? 0;
  const air = info?.nextEpisode ? airLabel(info.nextEpisode.airdate) : null;
  const label = next ? `${epLabel(next)} · ${next.name}` : e.at ? null : (e.progress?.next ?? null);
  return (
    <div className="min-w-0 flex-1">
      <p className="flex items-baseline gap-2">
        <span className="truncate text-[17px] font-semibold">{e.title}</span>
        {e.channel && <span className="shrink-0 text-[12.5px] text-muted">{e.channel}</span>}
      </p>
      {label ? (
        <>
          <p className="mt-0.5 truncate text-[14px] text-white/80">{label}</p>
          <div className="mt-2 flex items-center gap-2">
            <Bar value={total ? seen / total : 0} className="flex-1" />
            <span className="text-[12px] text-muted">{total - seen > 1 ? `${total - seen} to go` : "last one"}</span>
          </div>
        </>
      ) : (
        <p className="mt-0.5 text-[13.5px] text-muted">
          {e.kind === "movie" ? "Movie" : [lastSeenLabel(e), e.lastWatched && `watched ${whenLabel(e.lastWatched)}`].filter(Boolean).join(", ").replace(/^w/, "W") || "Not started"}
          {air && <span className="font-semibold text-gold"> · New {air}</span>}
        </p>
      )}
    </div>
  );
}
