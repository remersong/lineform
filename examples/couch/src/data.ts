// Couch's data layer. Each person's list ("titles") and diary ("watches") are private; what OMDb and TVmaze know
// about a title comes through the app's server (server/index.ts), which caches it.
import { euclid, type Doc } from "@euclid/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Episode, Info, Kind } from "../server/index";

export type { Episode, Info, Kind };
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
  /** Optional progress: the next episode to watch. */
  trackEpisodes?: boolean;
  season?: number;
  episode?: number;
  lastWatched?: string | null; // yyyy-mm-dd
  finishedAt?: string | null;
  addedAt: string;
};
/** One sitting, for the diary. */
export type Watch = { imdbId: string; kind: Kind; title: string; poster: string | null; date: string; season?: number; episode?: number };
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

/** All of a collection (paging past 100), refetched whenever it changes on any device. */
function useAll<T>(collection: string, orderBy: string) {
  const [items, setItems] = useState<Doc<T>[] | null>(null);
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const mine = ++ticket.current;
    const all: Doc<T>[] = [];
    let cursor: string | undefined;
    do {
      const page = await euclid.data.query<T>(collection, { orderBy, limit: 100, cursor });
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && all.length < 5000);
    if (mine === ticket.current) setItems(all);
  }, [collection, orderBy]);
  useEffect(() => {
    euclid.ready().then(load, () => {});
    return euclid.data.onChange(collection, () => void load());
  }, [collection, load]);
  return { items, reload: load };
}

export const useEntries = () => useAll<Entry>("titles", "-updatedAt");
export const useWatches = () => useAll<Watch>("watches", "-date");

// --- Writing ---

// One entry per title per person: the id is the IMDb id plus who it belongs to.
const entryId = (imdbId: string) => `${imdbId}_${euclid.user.id}`;

export function addTitle(r: SearchResult, list: List) {
  return euclid.data.set<Entry>("titles", entryId(r.imdbId), {
    imdbId: r.imdbId,
    kind: r.kind,
    title: r.title,
    year: r.year,
    poster: r.poster,
    list,
    addedAt: new Date().toISOString(),
    ...(list === "watched" && { finishedAt: today() }),
  });
}

export const updateEntry = (e: Doc<Entry>, patch: Partial<Entry>) => euclid.data.update<Entry>("titles", e.id, patch);

export function moveTo(e: Doc<Entry>, list: List) {
  return updateEntry(e, { list, ...(list === "watched" && !e.finishedAt && { finishedAt: today() }) });
}

export const rate = (e: Doc<Entry>, rating: Rating | null) => updateEntry(e, { rating, ...(rating === "gaveup" && { list: "watched" as List }) });

/**
 * Logs a sitting: adds it to the diary and updates the title. If episodes are tracked, the logged one is the current
 * one and the next becomes current (rolling into the next season when `seasonLength` says this one's done).
 */
export async function logWatch(e: Doc<Entry>, date: string, seasonLength?: number) {
  const tracked = e.kind === "series" && e.trackEpisodes && e.season && e.episode;
  await euclid.data.insert<Watch>("watches", {
    imdbId: e.imdbId,
    kind: e.kind,
    title: e.title,
    poster: e.poster,
    date,
    ...(tracked && { season: e.season, episode: e.episode }),
  });
  const patch: Partial<Entry> = { lastWatched: !e.lastWatched || date > e.lastWatched ? date : e.lastWatched };
  if (e.kind === "movie") Object.assign(patch, { list: "watched", finishedAt: e.finishedAt ?? date });
  else if (e.list === "want") patch.list = "watching";
  if (tracked) {
    const done = seasonLength && e.episode! >= seasonLength;
    Object.assign(patch, done ? { season: e.season! + 1, episode: 1 } : { episode: e.episode! + 1 });
  }
  return updateEntry(e, patch);
}

export const removeEntry = (e: Doc<Entry>) => euclid.data.remove("titles", e.id);
export const removeWatch = (w: Doc<Watch>) => euclid.data.remove("watches", w.id);

// --- The server: search and what's known about a title ---

async function server<T>(path: string, init?: { method: string; body: unknown }): Promise<T> {
  const res = await euclid.server.fetch(path, init && { method: init.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message ?? json?.error?.message ?? "Couldn't reach the server");
  return json as T;
}

export const search = (q: string) => server<SearchResult[]>(`/search?q=${encodeURIComponent(q)}`);
export const titleInfo = (imdbId: string) => server<Info>(`/titles/${imdbId}`);
export const seasonEpisodes = (imdbId: string, season: number) => server<Episode[]>(`/titles/${imdbId}/seasons/${season}`);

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
