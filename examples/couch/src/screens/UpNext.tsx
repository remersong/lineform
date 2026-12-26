// Up next: what you're in the middle of, most recently watched first, so you know your options tonight. Swipe a
// show to log tonight's episode; below, a few things from your want-to-watch list.
import { euclid, type Doc } from "@euclid/sdk";
import { Screen, Scroll, SwipeRow, TAB_BAR_SPACE, useNavigator, useToast } from "@euclid/ui";
import { ChevronRight } from "lucide-react";
import { useCouch } from "../App";
import { airLabel, logWatch, today, useInfos, whenLabel, type Entry } from "../data";
import { Empty, GoldButton, Header, Poster } from "../ui";
import { TitleScreen } from "./Title";

export function UpNext() {
  const { entries, openSearch } = useCouch();
  const nav = useNavigator();
  const toast = useToast();
  const all = entries.items ?? [];
  const watching = all
    .filter((e) => e.list === "watching")
    .sort((a, b) => (b.lastWatched ?? "").localeCompare(a.lastWatched ?? "") || b.addedAt.localeCompare(a.addedAt));
  const want = all.filter((e) => e.list === "want").sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  const infos = useInfos(watching.filter((e) => e.kind === "series").map((e) => e.imdbId));
  const open = (e: Doc<Entry>) => nav.push(<TitleScreen id={e.id} />, { title: e.title });

  const logTonight = async (e: Doc<Entry>) => {
    euclid.haptics.impact("medium");
    try {
      await logWatch(e, today());
      toast(e.kind === "movie" ? `Watched ${e.title}` : e.trackEpisodes && e.season ? `Logged S${e.season} E${e.episode}` : `Logged ${e.title}`);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  return (
    <Screen>
      <Header title="Up next" onSearch={openSearch} />
      <Scroll style={{ paddingBottom: TAB_BAR_SPACE }}>
        {entries.items && watching.length === 0 && (
          <Empty
            title="Nothing on the go"
            text="Shows you're watching show up here, so you know your options when you sit down."
            action={<div className="mx-auto w-56"><GoldButton onClick={openSearch}>Find a show</GoldButton></div>}
          />
        )}

        {watching.length > 0 && (
          <ul className="mx-4 overflow-hidden rounded-[22px] bg-card">
            {watching.map((e) => {
              const info = infos[e.imdbId];
              const air = info?.nextEpisode ? airLabel(info.nextEpisode.airdate) : null;
              const progress = e.trackEpisodes && e.season && e.episode ? `Next: S${e.season} E${e.episode}` : e.kind === "movie" ? "Movie" : e.year;
              return (
                <li key={e.id} className="border-b border-white/[0.06] last:border-0">
                  <SwipeRow actions={[{ label: e.kind === "movie" ? "Watched" : "Watched tonight", tone: "accent", onAction: () => logTonight(e) }]}>
                    <button onClick={() => open(e)} className="flex w-full items-center gap-3.5 bg-card px-3.5 py-3 text-left active:bg-raise">
                      <Poster src={e.poster} title={e.title} width={56} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[17px] font-semibold">{e.title}</p>
                        <p className="mt-0.5 text-[14px] text-muted">{progress}</p>
                        <p className="mt-0.5 text-[13.5px] text-muted">
                          {e.lastWatched ? `Watched ${whenLabel(e.lastWatched)}` : "Not started"}
                          {air && <span className="font-semibold text-gold"> · New {air}</span>}
                        </p>
                      </div>
                      <ChevronRight size={18} className="shrink-0 text-white/25" />
                    </button>
                  </SwipeRow>
                </li>
              );
            })}
          </ul>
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
