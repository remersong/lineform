// Library: everything on your list as posters, one list at a time: watching, want to watch, watched.
import type { Doc } from "@euclid/sdk";
import { Screen, Scroll, Segmented, TAB_BAR_SPACE, useNavigator } from "@euclid/ui";
import { useState } from "react";
import { useMarquee } from "../App";
import { LISTS, type Entry, type List } from "../data";
import { Bar, Empty, Header, Poster, RatingMark } from "../ui";
import { TitleScreen } from "./Title";

const ORDER: Record<List, (a: Doc<Entry>, b: Doc<Entry>) => number> = {
  watching: (a, b) => (b.lastWatched ?? "").localeCompare(a.lastWatched ?? ""),
  want: (a, b) => b.addedAt.localeCompare(a.addedAt),
  watched: (a, b) => (b.finishedAt ?? b.lastWatched ?? "").localeCompare(a.finishedAt ?? a.lastWatched ?? ""),
};

const EMPTY: Record<List, string> = {
  watching: "Shows you're in the middle of.",
  want: "Things you've heard about and want to get to.",
  watched: "Everything you've finished (or given up on), with what you thought.",
};

export function Library() {
  const { entries, openSearch } = useMarquee();
  const nav = useNavigator();
  const [list, setList] = useState<List>("watching");
  const shown = (entries.items ?? []).filter((e) => e.list === list).sort(ORDER[list]);
  const shows = shown.filter((e) => e.kind === "series").length;

  return (
    <Screen>
      <Header title="Library" onSearch={openSearch}>
        <div className="mt-3">
          <Segmented value={list} onChange={setList} label="Which list" options={LISTS.map((l) => ({ value: l.id, label: l.label }))} />
        </div>
      </Header>
      <Scroll style={{ paddingBottom: TAB_BAR_SPACE }}>
        {entries.items && shown.length === 0 && <Empty title="Nothing here yet" text={EMPTY[list]} />}
        {shown.length > 0 && (
          <>
            <p className="px-5 pb-3 text-[13px] text-muted">
              {shows} {shows === 1 ? "show" : "shows"} · {shown.length - shows} {shown.length - shows === 1 ? "movie" : "movies"}
            </p>
            <div className="grid grid-cols-3 gap-x-3 gap-y-5 px-4">
              {shown.map((e) => (
                <button key={e.id} onClick={() => nav.push(<TitleScreen id={e.id} />, { title: e.title })} className="min-w-0 text-left active:opacity-80">
                  <div className="relative">
                    <Poster src={e.poster} title={e.title} width={200} className="!h-auto aspect-[2/3] !w-full" />
                    {/* How far through it you are, like a paused video (Plex) */}
                    {e.progress && e.progress.total > 0 && e.progress.seen > 0 && e.progress.seen < e.progress.total && (
                      <div className="absolute inset-x-0 bottom-0 rounded-b-[10px] bg-gradient-to-t from-black/80 to-transparent px-2 pt-4 pb-2">
                        <Bar value={e.progress.seen / e.progress.total} />
                      </div>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[13px] leading-tight font-medium">{e.title}</p>
                  {e.rating ? <div className="mt-0.5"><RatingMark rating={e.rating} size={11.5} /></div> : <p className="mt-0.5 text-[11.5px] text-muted">{e.year}</p>}
                </button>
              ))}
            </div>
          </>
        )}
      </Scroll>
    </Screen>
  );
}
