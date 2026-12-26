// Marquee's data layer. Each person's list ("titles") and diary ("watches") are private; what OMDb and TVmaze know
// about a title comes through the app's server (server/index.ts), which caches it.
import { euclid, type Doc } from "@euclid/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Episode as SeasonEpisode, Info, Kind } from "../server/index";

export type { Info, Kind };
export type List = "want" | "watching" | "watched";
export type Rating = "loved" | "liked" | "fine" | "disliked" | "gaveup";

export const LISTS: { id: List; label: string }[] = [
  { id: "watching", label: "Watching" },
  { id: "want", label: "Want to watch" },
  { id: "watched", label: "Watched" },
];
export const RATINGS: { id: Rating; label: string }[] = [
  { id: "loved", label: "Loved" },
  { id: "liked", label: "Liked" },
  { id: "fine", label: "Fine" },
  { id: "disliked", label: "Didn't like" },
  { id: "gaveup", label: "Gave up" },
];
export const ratingLabel = (r?: Rating | null) => RATINGS.find((x) => x.id === r)?.label ?? null;

/** A title on someone's list. Basic facts are copied in so lists draw without a lookup. */
export type Entry = {
  imdbId: string;
  kind: Kind;
  title: string;
  year: string;
  poster: string | null;
  list: List;
  rating?: Rating | null;
  /** Episodes seen, by season: { "1": [1, 2, 3], "2": [1] }. Empty or missing: the show tracks dates only. */
  seen?: Record<string, number[]>;
  /** Copied in when episodes change, so lists can show progress without loading episodes. */
  progress?: { seen: number; total: number; next?: string | null } | null;
  /** Older versions kept a single "next episode"; read as everything before it being seen. */
  trackEpisodes?: boolean;
  season?: number;
  episode?: number;
  lastWatched?: string | null; // yyyy-mm-dd
  finishedAt?: string | null;
  addedAt: string;
};
/** One sitting, for the diary. */
export type Watch = { imdbId: string; kind: Kind; title: string; poster: string | null; date: string; season?: number; episode?: number; episodeName?: string };
export type SearchResult = { imdbId: string; title: string; year: string; kind: Kind; poster: string | null };

// --- Dates (the person's own time zone) ---

export const today = () => new Date().toLocaleDateString("sv");
export function daysAgo(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((new Date().setHours(0, 0, 0, 0) - new Date(y!, m! - 1, d!).getTime()) / 86_400_000);
}
export function whenLabel(date?: string | null) {
  if (!date) return null;
  const n = daysAgo(date);
  if (n <= 0) return "today";
  if (n === 1) return "yesterday";
  if (n < 7) return `${n} days ago`;
  if (n < 60) return `${Math.round(n / 7)} weeks ago`;
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(n > 300 && { year: "numeric" }) });
}
export function airLabel(airdate: string) {
  const n = -daysAgo(airdate);
  if (n < 0) return null;
  if (n === 0) return "tonight";
  if (n === 1) return "tomorrow";
  const [y, m, d] = airdate.split("-").map(Number);
  const date = new Date(y!, m! - 1, d!);
  return n < 7 ? date.toLocaleDateString(undefined, { weekday: "long" }) : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// --- Reading: every document, kept live ---

// Writes show on screen at once and save in the background (optimistic). Each collection's screens register here;
// a write patches them immediately, and refetches are held back until the write lands so nothing flickers back.
type AnyDoc = Doc<Record<string, unknown>>;
const stores = new Map<string, Set<{ patch: (fn: (items: AnyDoc[]) => AnyDoc[]) => void; reload: () => void }>>();
const inFlight = new Map<string, number>();

function patchLocal(collection: string, fn: (items: AnyDoc[]) => AnyDoc[]) {
  stores.get(collection)?.forEach((s) => s.patch(fn));
}

/** Runs a save for a collection; when the last pending one lands (or fails), refetch the truth. */
async function saving<R>(collection: string, work: Promise<R>): Promise<R> {
  inFlight.set(collection, (inFlight.get(collection) ?? 0) + 1);
  try {
    return await work;
  } finally {
    const left = (inFlight.get(collection) ?? 1) - 1;
    inFlight.set(collection, left);
    if (!left) stores.get(collection)?.forEach((s) => s.reload());
  }
}

const stamp = () => new Date().toISOString();

/** All of a collection (paging past 100), refetched whenever it changes on any device. */
function useAll<T>(collection: string, orderBy: string) {
  const [items, setItems] = useState<Doc<T>[] | null>(null);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    if (inFlight.get(collection)) return; // a save is on its way; its own refetch follows
    const mine = ++ticket.current;
    const all: Doc<T>[] = [];
    let cursor: string | undefined;
    do {
      const page = await euclid.data.query<T>(collection, { orderBy, limit: 100, cursor });
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && all.length < 5000);
    if (mine === ticket.current && !inFlight.get(collection)) setItems(all);
  }, [collection, orderBy]);
  useEffect(() => {
    euclid.ready().then(load, () => {});
    const store = {
      patch: (fn: (items: AnyDoc[]) => AnyDoc[]) => {
        ticket.current++; // drop any fetch that started before this change
        setItems((old) => (old ? (fn(old as unknown as AnyDoc[]) as unknown as Doc<T>[]) : old));
      },
      reload: () => void load(),
    };
    const set = stores.get(collection) ?? new Set();
    set.add(store);
    stores.set(collection, set);
    const off = euclid.data.onChange(collection, () => void load());
    return () => {
      set.delete(store);
      off();
    };
  }, [collection, load]);
  return { items, reload: load };
}

export const useEntries = () => useAll<Entry>("titles", "-updatedAt");
export const useWatches = () => useAll<Watch>("watches", "-date");

// --- Writing ---

// One entry per title per person: the id is the IMDb id plus who it belongs to.
const entryId = (imdbId: string) => `${imdbId}_${euclid.user.id}`;

export function addTitle(r: SearchResult, list: List) {
  const id = entryId(r.imdbId);
  const data: Entry = {
    imdbId: r.imdbId,
    kind: r.kind,
    title: r.title,
    year: r.year,
    poster: r.poster,
    list,
    addedAt: stamp(),
    ...(list === "watched" && { finishedAt: today() }),
  };
  patchLocal("titles", (items) => [{ ...data, id, ownerId: euclid.user.id, createdAt: stamp(), updatedAt: stamp() } as unknown as AnyDoc, ...items.filter((x) => x.id !== id)]);
  return saving("titles", euclid.data.set<Entry>("titles", id, data));
}

export function updateEntry(e: Doc<Entry>, patch: Partial<Entry>) {
  patchLocal("titles", (items) => items.map((x) => (x.id === e.id ? { ...x, ...patch, updatedAt: stamp() } : x)));
  return saving("titles", euclid.data.update<Entry>("titles", e.id, patch));
}

export function moveTo(e: Doc<Entry>, list: List) {
  return updateEntry(e, { list, ...(list === "watched" && !e.finishedAt && { finishedAt: today() }) });
}

export const rate = (e: Doc<Entry>, rating: Rating | null) => updateEntry(e, { rating, ...(rating === "gaveup" && { list: "watched" as List }) });

/** Removes a title; returns a function that puts it back exactly as it was (for Undo). */
export function removeEntry(e: Doc<Entry>) {
  patchLocal("titles", (items) => items.filter((x) => x.id !== e.id));
  const done = saving("titles", euclid.data.remove("titles", e.id));
  return done.then(() => () => {
    const { id, ownerId: _o, createdAt: _c, updatedAt: _u, ...data } = e;
    patchLocal("titles", (items) => [e as unknown as AnyDoc, ...items]);
    return saving("titles", euclid.data.set<Entry>("titles", id, data as Entry)).then(() => {});
  });
}

function addWatch(w: Watch) {
  const temp = { ...w, id: `local-${Math.random().toString(36).slice(2)}`, ownerId: euclid.user.id, createdAt: stamp(), updatedAt: stamp() };
  patchLocal("watches", (items) => [temp as unknown as AnyDoc, ...items].sort((a, b) => String(b.date).localeCompare(String(a.date))));
  return saving("watches", euclid.data.insert<Watch>("watches", w));
}

/** Deletes a diary entry; returns a function that adds it back (for Undo). */
export function removeWatch(w: Doc<Watch>) {
  patchLocal("watches", (items) => items.filter((x) => x.id !== w.id));
  return saving("watches", euclid.data.remove("watches", w.id)).then(() => () => {
    const { id: _i, ownerId: _o, createdAt: _c, updatedAt: _u, ...data } = w;
    return addWatch(data as Watch).then(() => {});
  });
}

/** Logs a sitting without an episode (a movie, or a show you don't track by episode). Resolves to an Undo. */
export async function logWatch(e: Doc<Entry>, date: string) {
  const before: Partial<Entry> = { lastWatched: e.lastWatched ?? null, list: e.list, finishedAt: e.finishedAt ?? null };
  const patch: Partial<Entry> = { lastWatched: !e.lastWatched || date > e.lastWatched ? date : e.lastWatched };
  if (e.kind === "movie") Object.assign(patch, { list: "watched", finishedAt: e.finishedAt ?? date });
  else if (e.list === "want") patch.list = "watching";
  const [watch] = await Promise.all([addWatch({ imdbId: e.imdbId, kind: e.kind, title: e.title, poster: e.poster, date }), updateEntry(e, patch)]);
  return async () => {
    await Promise.all([removeWatch(watch), updateEntry({ ...e, ...patch }, before)]);
  };
}

// --- Episodes ---

export type Episode = {
  season: number;
  number: number;
  name: string;
  airdate: string | null; // yyyy-mm-dd, local to the network
  runtime: number | null;
  image: string | null;
  summary: string | null;
};
export const epKey = (season: number, number: number) => `${season}:${number}`;
export const epLabel = (e: { season: number; number: number }) => `S${e.season} E${e.number}`;
export const aired = (e: Episode) => !!e.airdate && e.airdate <= today();

const episodeCache = new Map<string, Promise<Episode[]>>();
const strip = (html: string | null) => (html ? html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || null : null);

/** Every regular episode of a show: from TVmaze in one call, or OMDb season by season when TVmaze doesn't know it. */
export function loadEpisodes(info: Info): Promise<Episode[]> {
  const key = info.imdbId;
  if (!episodeCache.has(key)) {
    const load = async (): Promise<Episode[]> => {
      if (info.tvmazeId) {
        const res = await fetch(`https://api.tvmaze.com/shows/${info.tvmazeId}/episodes`);
        if (res.ok) {
          const list = (await res.json()) as { season: number; number: number | null; name: string; airdate: string; runtime: number | null; image: { medium?: string } | null; summary: string | null }[];
          return list
            .filter((x) => x.number !== null)
            .map((x) => ({ season: x.season, number: x.number!, name: x.name, airdate: x.airdate || null, runtime: x.runtime, image: x.image?.medium ?? null, summary: strip(x.summary) }));
        }
      }
      const out: Episode[] = [];
      for (let n = 1; n <= (info.totalSeasons ?? 0); n++) {
        const season = await server<SeasonEpisode[]>(`/titles/${info.imdbId}/seasons/${n}`).catch(() => []);
        out.push(...season.map((x) => ({ season: n, number: x.number, name: x.title, airdate: x.released, runtime: null, image: null, summary: null })));
      }
      return out;
    };
    episodeCache.set(key, load().catch((e) => (episodeCache.delete(key), Promise.reject(e))));
  }
  return episodeCache.get(key)!;
}

export function useEpisodes(info: Info | null | undefined) {
  const [episodes, setEpisodes] = useState<Episode[] | null>(null);
  const id = info?.kind === "series" ? info.imdbId : null;
  useEffect(() => {
    if (!id || !info) return;
    let live = true;
    loadEpisodes(info).then((x) => live && setEpisodes(x), () => live && setEpisodes([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, info?.tvmazeId]);
  return episodes;
}

/** Episodes for several shows (Up next), keyed by IMDb id. */
export function useEpisodesFor(infos: Info[]) {
  const [all, setAll] = useState<Record<string, Episode[]>>({});
  const key = infos.map((i) => `${i.imdbId}:${i.tvmazeId}`).join(",");
  useEffect(() => {
    let live = true;
    for (const info of infos) loadEpisodes(info).then((x) => live && setAll((old) => ({ ...old, [info.imdbId]: x })), () => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return all;
}

/** Which episodes someone has seen. Older entries kept one "next episode": everything before it counts as seen. */
export function seenSet(e: Entry, episodes: Episode[] | null): Set<string> {
  if (e.seen && Object.keys(e.seen).length) {
    return new Set(Object.entries(e.seen).flatMap(([s, list]) => list.map((n) => epKey(Number(s), n))));
  }
  if (e.trackEpisodes && e.season && e.episode && episodes) {
    return new Set(episodes.filter((x) => x.season < e.season! || (x.season === e.season && x.number < e.episode!)).map((x) => epKey(x.season, x.number)));
  }
  return new Set();
}

export type Progress = {
  seen: Set<string>;
  /** The next aired episode after the last one seen (or the first unseen). Null when caught up or not tracking. */
  next: Episode | null;
  /** The next episode still to air, if any. */
  upcoming: Episode | null;
  airedCount: number;
  seenCount: number;
  tracking: boolean;
  caughtUp: boolean;
};

export function progressOf(e: Entry, episodes: Episode[] | null): Progress {
  const seen = seenSet(e, episodes);
  const list = episodes ?? [];
  const airedList = list.filter(aired);
  const tracking = seen.size > 0;
  // Continue after the furthest episode seen; fall back to the first unseen if everything after it is seen.
  const lastIndex = list.reduce((at, x, i) => (seen.has(epKey(x.season, x.number)) ? i : at), -1);
  const after = airedList.find((x) => list.indexOf(x) > lastIndex && !seen.has(epKey(x.season, x.number)));
  const next = tracking ? (after ?? airedList.find((x) => !seen.has(epKey(x.season, x.number))) ?? null) : null;
  const upcoming = list.find((x) => !aired(x)) ?? null;
  const seenCount = airedList.filter((x) => seen.has(epKey(x.season, x.number))).length;
  return { seen, next, upcoming, airedCount: airedList.length, seenCount, tracking, caughtUp: tracking && !next };
}

/**
 * Marks episodes seen (or not). The tapped episode goes in the diary for `date`; catching up on earlier ones
 * doesn't (you didn't watch them today). Keeps the list's progress summary current.
 */
export async function setSeen(
  e: Doc<Entry>,
  episodes: Episode[],
  changes: Episode[],
  watched: boolean,
  options: { date?: string; diary?: Episode | null; watches?: Doc<Watch>[] } = {},
): Promise<() => Promise<void>> {
  const seen = seenSet(e, episodes);
  for (const x of changes) seen[watched ? "add" : "delete"](epKey(x.season, x.number));
  const bySeason: Record<string, number[]> = {};
  for (const k of seen) {
    const [s, n] = k.split(":");
    (bySeason[s!] ??= []).push(Number(n));
  }
  for (const list of Object.values(bySeason)) list.sort((a, b) => a - b);
  const date = options.date ?? today();
  const p = progressOf({ ...e, seen: bySeason, trackEpisodes: false }, episodes);
  const before: Partial<Entry> = { seen: e.seen ?? {}, progress: e.progress ?? null, lastWatched: e.lastWatched ?? null, list: e.list, trackEpisodes: e.trackEpisodes ?? false };
  const patch: Partial<Entry> = {
    seen: bySeason,
    trackEpisodes: false,
    progress: { seen: p.seenCount, total: p.airedCount, next: p.next ? `${epLabel(p.next)} · ${p.next.name}` : null },
  };
  const ep = options.diary;
  if (watched && ep) {
    patch.lastWatched = !e.lastWatched || date > e.lastWatched ? date : e.lastWatched;
    if (e.list === "want") patch.list = "watching";
  }
  const jobs: Promise<unknown>[] = [updateEntry(e, patch)];
  const logged = watched && ep ? addWatch({ imdbId: e.imdbId, kind: e.kind, title: e.title, poster: e.poster, date, season: ep.season, episode: ep.number, episodeName: ep.name }) : null;
  if (logged) jobs.push(logged);
  // Unchecking something logged today takes it back out of the diary.
  const takenOut = !watched
    ? (options.watches ?? []).filter((w) => w.imdbId === e.imdbId && w.date === today() && changes.some((x) => x.season === w.season && x.number === w.episode))
    : [];
  const restores = takenOut.map((w) => removeWatch(w));
  await Promise.all([...jobs, ...restores]);
  return async () => {
    const undo: Promise<unknown>[] = [updateEntry({ ...e, ...patch }, before)];
    if (logged) undo.push(removeWatch(await logged));
    for (const r of restores) undo.push((await r)());
    await Promise.all(undo);
  };
}


// --- The server: search and what's known about a title ---

async function server<T>(path: string, init?: { method: string; body: unknown }): Promise<T> {
  const res = await euclid.server.fetch(path, init && { method: init.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message ?? json?.error?.message ?? "Couldn't reach the server");
  return json as T;
}

export const search = (q: string) => server<SearchResult[]>(`/search?q=${encodeURIComponent(q)}`);
export const titleInfo = (imdbId: string) => server<Info>(`/titles/${imdbId}`);


/** Info for many titles (next episodes, ratings), for list screens. Fills in a few at a time. */
export function useInfos(ids: string[]) {
  const [infos, setInfos] = useState<Record<string, Info>>({});
  const key = [...new Set(ids)].sort().join(",");
  useEffect(() => {
    if (!key) return;
    let live = true;
    const wanted = key.split(",");
    (async () => {
      // A few passes: the server refreshes up to three stale titles per call.
      for (let pass = 0; pass < 4 && live; pass++) {
        const got = await server<Record<string, Info>>("/titles", { method: "POST", body: { ids: wanted } }).catch(() => ({}) as Record<string, Info>);
        if (!live) return;
        setInfos((old) => ({ ...old, ...got }));
        if (wanted.every((id) => got[id])) return;
      }
    })();
    return () => {
      live = false;
    };
  }, [key]);
  return infos;
}

/** One title's info, fetched when shown. */
export function useInfo(imdbId: string) {
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    titleInfo(imdbId).then((i) => live && setInfo(i), (e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [imdbId]);
  return { info, error };
}
