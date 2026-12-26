// One show or movie: its poster as the backdrop, what IMDb and TVmaze know, and everything you track about it.
import { euclid, type Doc } from "@euclid/sdk";
import { Screen, Scroll, Segmented, Sheet, Stepper, Toggle, useNavigator, useToast } from "@euclid/ui";
import { ChevronLeft, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { useCouch } from "../App";
import {
  airLabel,
  LISTS,
  logWatch,
  moveTo,
  rate,
  RATINGS,
  removeEntry,
  seasonEpisodes,
  today,
  updateEntry,
  useInfo,
  whenLabel,
  type Entry,
  type Episode,
} from "../data";
import { GoldButton, Poster, RatingIcon, ratingColor } from "../ui";

export function TitleScreen({ id }: { id: string }) {
  const { entries, watches } = useCouch();
  const entry = entries.items?.find((e) => e.id === id);
  if (!entry) return <Gone />;
  return <Title entry={entry} history={(watches.items ?? []).filter((w) => w.imdbId === entry.imdbId)} />;
}

function Gone() {
  const nav = useNavigator();
  return (
    <div className="p-6">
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

function Title({ entry: e, history }: { entry: Doc<Entry>; history: { id: string; date: string; season?: number; episode?: number }[] }) {
  const nav = useNavigator();
  const toast = useToast();
  const { info, error } = useInfo(e.imdbId);
  const [moreText, setMoreText] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const episodes = useSeason(e);
  const series = e.kind === "series";
  const next = info?.nextEpisode;
  const air = next ? airLabel(next.airdate) : null;
  const current = e.trackEpisodes && e.episode ? episodes?.find((x) => x.number === e.episode) : undefined;

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) toast(done);
    } catch (err) {
      toast((err as Error).message);
    }
  };
  const log = async (date: string) => {
    setBusy(true);
    euclid.haptics.notification("success");
    await run(() => logWatch(e, date, episodes?.length), date === today() ? "Logged for today" : `Logged for ${whenLabel(date)}`);
    setBusy(false);
  };
  const remove = async () => {
    const answer = await euclid.ui.dialog({
      kind: "sheet",
      title: `Remove ${e.title}?`,
      message: "It comes off your lists. Your diary keeps the dates you watched it.",
      buttons: [
        { id: "remove", label: "Remove", style: "destructive" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (answer !== "remove") return;
    nav.pop();
    await run(() => removeEntry(e));
  };

  const facts = [series ? "TV series" : "Movie", info?.year ?? e.year, series && info?.totalSeasons ? `${info.totalSeasons} season${info.totalSeasons > 1 ? "s" : ""}` : info?.runtime].filter(Boolean);

  return (
    <Screen>
      <Scroll>
        {/* The poster, blurred, is the page's backdrop: every title gets its own color. */}
        <div className="relative overflow-hidden">
          {e.poster && <img src={e.poster} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-55 blur-2xl" />}
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-bg/40 to-bg" />
          <div className="relative px-5 pb-5" style={{ paddingTop: "max(14px, var(--euclid-capsule-height, 0px))" }}>
            <BackButton onClick={nav.pop} />
            <div className="mt-4 flex items-end gap-4">
              <Poster src={info?.poster ?? e.poster} title={e.title} width={118} className="shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]" />
              <div className="min-w-0 pb-1">
                <h1 className="text-[26px] leading-tight font-bold tracking-tight">{e.title}</h1>
                <p className="mt-1 text-[14px] text-white/70">{facts.join(" · ")}</p>
                {info?.imdbRating && (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-black/35 px-2 py-1 text-[14px] font-bold backdrop-blur">
                    <Star size={14} fill="#f5c518" color="#f5c518" /> {info.imdbRating}
                    <span className="font-medium text-white/60">IMDb</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6 px-5 pb-[max(28px,env(safe-area-inset-bottom))]">
          {(info?.genre || info?.network || info?.status) && (
            <p className="text-[14px] text-muted">
              {[info.genre, info.network, series && info.status === "Ended" ? "Ended" : null].filter(Boolean).join(" · ")}
            </p>
          )}
          {series && next && air && (
            <p className="rounded-2xl bg-gold/12 px-4 py-3 text-[15px]">
              <span className="font-bold text-gold">New episode {air}</span>
              <span className="text-white/70"> · S{next.season} E{next.number}{next.name ? ` · ${next.name}` : ""}</span>
            </p>
          )}
          {info?.plot && (
            <button onClick={() => setMoreText(!moreText)} className={`block text-left text-[15.5px] leading-relaxed text-white/85 ${moreText ? "" : "line-clamp-3"}`}>
              {info.plot}
            </button>
          )}
          {error && !info && <p className="text-[14px] text-muted">{error}</p>}

          <Segmented label="List" value={e.list} onChange={(list) => run(() => moveTo(e, list))} options={LISTS.map((l) => ({ value: l.id, label: l.label }))} />

          <div className="space-y-2">
            <GoldButton onClick={() => log(today())} disabled={busy}>
              {series ? (e.trackEpisodes && e.season ? `Watched S${e.season} E${e.episode} today` : "Watched today") : "Watched it today"}
            </GoldButton>
            <div className="flex items-center justify-between px-1 text-[14px]">
              <span className="text-muted">{e.lastWatched ? `Last watched ${whenLabel(e.lastWatched)}` : "Not watched yet"}</span>
              <button onClick={() => setPicking(true)} className="font-semibold text-gold">
                Another day
              </button>
            </div>
          </div>

          {series && (
            <section className="rounded-[20px] bg-card">
              <div className="flex items-center justify-between px-4 py-3.5">
                <div>
                  <p className="text-[16px] font-semibold">Keep track of episodes</p>
                  <p className="text-[13px] text-muted">Optional: handy when you switch TVs</p>
                </div>
                <Toggle checked={!!e.trackEpisodes} onChange={(on) => run(() => updateEntry(e, { trackEpisodes: on, season: e.season ?? 1, episode: e.episode ?? 1 }))} label="Keep track of episodes" />
              </div>
              {e.trackEpisodes && (
                <div className="border-t border-white/[0.06] px-4 py-3">
                  <Row label="Season">
                    <Stepper label="Season" value={e.season ?? 1} min={1} max={info?.totalSeasons ?? 99} onChange={(season) => run(() => updateEntry(e, { season, episode: 1 }))} />
                  </Row>
                  <Row label="Next episode">
                    <Stepper label="Episode" value={e.episode ?? 1} min={1} max={episodes?.length || 99} onChange={(episode) => run(() => updateEntry(e, { episode }))} />
                  </Row>
                  {current && <p className="pt-1 text-[14px] text-muted">S{e.season} E{e.episode} · {current.title}</p>}
                </div>
              )}
            </section>
          )}

          <section>
            <h2 className="pb-2.5 text-[15px] font-semibold text-muted">What did you think?</h2>
            <div className="grid grid-cols-5 gap-2">
              {RATINGS.map((r) => {
                const on = e.rating === r.id;
                return (
                  <button
                    key={r.id}
                    onClick={() => {
                      euclid.haptics.selection();
                      void run(() => rate(e, on ? null : r.id));
                    }}
                    className="flex flex-col items-center gap-1.5 rounded-2xl py-3 transition active:scale-95"
                    style={{ background: on ? `${ratingColor(r.id)}26` : "var(--color-card)", boxShadow: on ? `inset 0 0 0 1.5px ${ratingColor(r.id)}` : "none" }}
                  >
                    <RatingIcon rating={r.id} />
                    <span className="text-[11.5px] font-semibold leading-tight" style={{ color: on ? ratingColor(r.id) : "var(--color-muted)" }}>
                      {r.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {history.length > 0 && (
            <section>
              <h2 className="pb-2.5 text-[15px] font-semibold text-muted">Watched</h2>
              <ul className="rounded-[20px] bg-card px-4">
                {history.slice(0, 12).map((w) => (
                  <li key={w.id} className="flex justify-between border-b border-white/[0.06] py-2.5 text-[15px] last:border-0">
                    <span>{new Date(`${w.date}T12:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
                    {w.season && w.episode && <span className="text-muted">S{w.season} E{w.episode}</span>}
                  </li>
                ))}
              </ul>
              {history.length > 12 && <p className="pt-2 text-center text-[13px] text-muted">and {history.length - 12} more in your diary</p>}
            </section>
          )}

          <button onClick={remove} className="w-full py-2 text-[15px] font-semibold text-red-400">
            Remove from Couch
          </button>
        </div>
      </Scroll>
      <PickDay open={picking} onClose={() => setPicking(false)} onPick={(d) => (setPicking(false), log(d))} />
    </Screen>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-[15px]">{label}</span>
      {children}
    </div>
  );
}

/** The current season's episodes (for names and when a season ends), when episodes are tracked. */
function useSeason(e: Entry) {
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  useEffect(() => {
    if (e.kind !== "series" || !e.trackEpisodes || !e.season) return setEpisodes(null);
    let live = true;
    seasonEpisodes(e.imdbId, e.season).then((x) => live && setEpisodes(x), () => live && setEpisodes(null));
    return () => {
      live = false;
    };
  }, [e.imdbId, e.kind, e.trackEpisodes, e.season]);
  return episodes;
}

function PickDay({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (date: string) => void }) {
  const [date, setDate] = useState(today());
  return (
    <Sheet open={open} onClose={onClose} detents={[0.42]} label="Watched on">
      <div className="space-y-4 px-5 pt-2 pb-6">
        <p className="text-center text-[17px] font-semibold">When did you watch it?</p>
        <input
          type="date"
          value={date}
          max={today()}
          onChange={(x) => setDate(x.target.value)}
          className="block h-12 w-full rounded-2xl bg-raise px-4 text-[17px] text-ink outline-none"
        />
        <GoldButton onClick={() => date && onPick(date)}>Log it</GoldButton>
      </div>
    </Sheet>
  );
}
