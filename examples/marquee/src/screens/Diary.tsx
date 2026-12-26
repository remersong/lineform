// Diary: every sitting, newest first, by month. At the top, what you were watching on this day in years past.
import { lineform, type Doc } from "@lineform/sdk";
import { Screen, Scroll, SwipeRow, TAB_BAR_SPACE, useNavigator, useToast } from "@lineform/ui";
import { useMarquee } from "../App";
import { removeWatch, today, type Watch } from "../data";
import { Empty, Header, Poster, RatingMark } from "../ui";
import { TitleScreen } from "./Title";

const parse = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y!, m! - 1, day!);
};

/** Watches from earlier years within a few days of today's date, nearest years first. */
function yearsAgo(watches: Doc<Watch>[]) {
  const now = parse(today());
  const out = new Map<number, Doc<Watch>[]>();
  for (const w of watches) {
    const d = parse(w.date);
    const years = now.getFullYear() - d.getFullYear();
    if (years < 1) continue;
    const sameDay = new Date(d);
    sameDay.setFullYear(now.getFullYear());
    if (Math.abs(sameDay.getTime() - now.getTime()) > 3 * 86_400_000) continue;
    out.set(years, [...(out.get(years) ?? []), w]);
  }
  return [...out.entries()].sort((a, b) => a[0] - b[0]);
}

export function Diary() {
  const { watches, entries, openSearch } = useMarquee();
  const nav = useNavigator();
  const toast = useToast();
  const all = watches.items ?? [];
  const past = yearsAgo(all);
  const byId = new Map((entries.items ?? []).map((e) => [e.imdbId, e]));
  const months = new Map<string, Doc<Watch>[]>();
  for (const w of all) {
    const key = w.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), w]);
  }
  const open = (imdbId: string) => {
    const e = byId.get(imdbId);
    if (e) nav.push(<TitleScreen id={e.id} />, { title: e.title });
  };
  const remove = (w: Doc<Watch>) => {
    lineform.haptics.impact("light");
    const done = removeWatch(w);
    done.catch((e: Error) => toast(e.message));
    toast(`Deleted ${w.title}, ${parse(w.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`, { action: { label: "Undo", onAction: () => void done.then((undo) => undo()) } });
  };

  return (
    <Screen>
      <Header title="Diary" onSearch={() => openSearch()} />
      <Scroll style={{ paddingBottom: TAB_BAR_SPACE }}>
        {watches.items && all.length === 0 && <Empty title="Your diary is empty" text="Every time you log a show or a movie, it's kept here by date, so years from now you can look back." />}

        {past.length > 0 && (
          <section className="mx-4 mb-6 overflow-hidden rounded-[22px] bg-gradient-to-br from-[#3a2a0c] to-[#1a1a21] p-4">
            <h2 className="text-[13px] font-semibold text-gold">On this day</h2>
            <div className="mt-3 space-y-3">
              {past.map(([years, list]) => (
                <div key={years}>
                  <p className="text-[15px] font-bold">{years === 1 ? "A year ago" : `${years} years ago`}</p>
                  <div className="mt-2 flex gap-3 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
                    {list.map((w) => (
                      <button key={w.id} onClick={() => open(w.imdbId)} className="w-[72px] shrink-0 text-left">
                        <Poster src={w.poster} title={w.title} width={72} />
                        <p className="mt-1 truncate text-[12px]">{w.title}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {[...months.entries()].map(([month, list]) => (
          <section key={month} className="mb-6">
            <h2 className="px-5 pb-2 text-[15px] font-semibold text-muted">
              {parse(`${month}-01`).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </h2>
            <ul className="mx-4 overflow-hidden rounded-[22px] bg-card">
              {list.map((w) => {
                const entry = byId.get(w.imdbId);
                const d = parse(w.date);
                return (
                  <li key={w.id} className="border-b border-white/[0.06] last:border-0">
                    <SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: () => remove(w) }]}>
                      <button onClick={() => open(w.imdbId)} className="flex w-full items-center gap-3.5 bg-card px-4 py-2.5 text-left active:bg-raise">
                        <div className="w-9 shrink-0 text-center">
                          <p className="text-[20px] leading-none font-bold">{d.getDate()}</p>
                          <p className="mt-0.5 text-[11px] uppercase text-muted">{d.toLocaleDateString(undefined, { weekday: "short" })}</p>
                        </div>
                        <Poster src={w.poster} title={w.title} width={38} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[16px] font-semibold">{w.title}</p>
                          <p className="truncate text-[13px] text-muted">
                            {w.season && w.episode ? `S${w.season} E${w.episode}${w.episodeName ? ` · ${w.episodeName}` : ""}` : w.kind === "movie" ? "Movie" : "Show"}
                          </p>
                        </div>
                        {entry && <RatingMark e={entry} size={14} />}
                      </button>
                    </SwipeRow>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </Scroll>
    </Screen>
  );
}
