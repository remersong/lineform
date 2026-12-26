// Library: everything on your list as posters, one list at a time. Paused shows sit at the end of Watching. Sorting and
// narrowing hide behind one button, and the line under each poster shows whatever you sorted by.
import type { Doc } from "@lineform/sdk";
import { Screen, Scroll, Segmented, TAB_BAR_SPACE, useNavigator } from "@lineform/ui";
import { ArrowUpDown, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useMarquee } from "../App";
import { LISTS, shelfOf, sorted, SORTS, whenLabel, type Entry, type Shelf, type Sort } from "../data";
import { Bar, Empty, Header, Imdb, Poster, RatingMark } from "../ui";
import { NO_FILTERS, SortSheet, type Filters } from "./Sort";
import { TitleScreen } from "./Title";

const EMPTY: Record<Shelf, string> = {
  watching: "Shows you're in the middle of.",
  want: "Things you've heard about and want to get to.",
  watched: "Everything you've finished (or given up on), with what you thought.",
};

export function Library() {
  const { entries, openSearch, prefs } = useMarquee();
  const nav = useNavigator();
  const [list, setList] = useState<Shelf>("watching");
  const [sorting, setSorting] = useState(false);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const sort = prefs.sort ?? "recent";
  const here = useMemo(() => (entries.items ?? []).filter((e) => shelfOf(e) === list), [entries.items, list]);
  const shown = useMemo(
    () =>
      sorted(
        here.filter((e) => (!filters.person || e.people?.includes(filters.person)) && (!filters.channel || e.channel === filters.channel) && (filters.kind === "all" || e.kind === filters.kind)),
        sort,
      ),
    [here, filters, sort],
  );
  const shows = shown.filter((e) => e.kind === "series").length;
  const movies = shown.length - shows;
  const paused = shown.filter((e) => e.list === "paused");
  const active = paused.length ? shown.filter((e) => e.list !== "paused") : shown;
  const applied = [filters.person && `with ${filters.person}`, filters.channel && `on ${filters.channel}`, filters.kind !== "all" && (filters.kind === "series" ? "shows only" : "movies only")].filter(Boolean).join(", ");
  const grid = (items: Doc<Entry>[]) => (
    <div className="grid grid-cols-3 items-start gap-x-3 gap-y-5 px-4">
      {items.map((e) => (
        <Tile key={e.id} e={e} sort={sort} onOpen={() => nav.push(<TitleScreen id={e.id} />, { title: e.title })} />
      ))}
    </div>
  );

  return (
    <Screen>
      <Header title="Library" onSearch={() => openSearch()}>
        <div className="mt-3">
          <Segmented value={list} onChange={setList} label="Which list" options={LISTS.map((l) => ({ value: l.id, label: l.label }))} />
        </div>
      </Header>
      <Scroll key={list} style={{ paddingBottom: TAB_BAR_SPACE }}>
        {entries.items && here.length === 0 && <Empty title="Nothing here yet" text={EMPTY[list]} />}
        {here.length > 0 && (
          <div className="flex min-h-11 items-center gap-2 pr-3 pb-2 pl-5">
            <p className="min-w-0 flex-1 text-[13px] text-muted">
              {[shows && `${shows} ${shows === 1 ? "show" : "shows"}`, movies && `${movies} ${movies === 1 ? "movie" : "movies"}`].filter(Boolean).join(" · ") || "No matches"}
              {applied && (
                <button aria-label={`Clear: ${applied}`} onClick={() => setFilters(NO_FILTERS)} className="ml-2 inline-flex items-center gap-1 py-2 font-semibold text-gold">
                  {applied} <X size={14} strokeWidth={2.8} />
                </button>
              )}
            </p>
            <button onClick={() => setSorting(true)} className="flex h-11 shrink-0 items-center gap-1.5 px-2 text-[14px] font-semibold text-ink active:opacity-60">
              <ArrowUpDown size={15} strokeWidth={2.5} className="text-muted" /> {SORTS.find((s) => s.id === sort)!.label}
            </button>
          </div>
        )}
        {active.length > 0 && grid(active)}
        {paused.length > 0 && (
          <section className="pt-7">
            <h2 className="px-5 pb-3 text-[15px] font-semibold text-muted">Paused</h2>
            <div className="opacity-70">{grid(paused)}</div>
          </section>
        )}
      </Scroll>
      <SortSheet open={sorting} onClose={() => setSorting(false)} filters={filters} onFilters={setFilters} within={here} count={shown.length} />
    </Screen>
  );
}

function Tile({ e, sort, onOpen }: { e: Doc<Entry>; sort: Sort; onOpen: () => void }) {
  const year = <span className="text-[11.5px] text-muted">{e.year}</span>;
  const line = sort === "imdb" ? <Imdb rating={e.imdbRating} size={12.5} /> : sort === "recent" && e.lastWatched && !e.rating && !e.score ? <span className="text-[11.5px] text-muted">{whenLabel(e.lastWatched)}</span> : e.rating || e.score ? <RatingMark e={e} size={12.5} /> : year;
  return (
    <button onClick={onOpen} className="min-w-0 text-left active:opacity-80" style={{ contentVisibility: "auto", containIntrinsicSize: "auto 215px" }}>
      <div className="relative">
        <Poster src={e.poster} title={e.title} width={112} className="!h-auto aspect-[2/3] !w-full" />
        {/* How far through it you are, like a paused video (Plex) */}
        {e.progress && e.progress.total > 0 && e.progress.seen > 0 && e.progress.seen < e.progress.total && (
          <div className="absolute inset-x-0 bottom-0 rounded-b-[10px] bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-2">
            <Bar value={e.progress.seen / e.progress.total} />
          </div>
        )}
      </div>
      <p className="mt-1.5 line-clamp-2 text-[13px] leading-tight font-medium">{e.title}</p>
      <div className="mt-0.5">{line}</div>
    </button>
  );
}
