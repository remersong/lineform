// Marquee's backend: looks shows and movies up on OMDb (IMDb ratings, posters, plots, seasons) and TVmaze (whether a
// show is still running and when the next episode airs), and caches what it finds in "info" so the app is fast and
// OMDb's free daily limit never matters. The OMDb key is the owner's, added by Lineform; it never reaches a phone.
import { route, type Context, type Server } from "@lineform/server";
import starter from "./starter.json";

const OMDB = "https://www.omdbapi.com/";
const TVMAZE = "https://api.tvmaze.com";
const FRESH_DAYS = 3; // ratings barely move; next-episode dates do
const DAY = 86_400_000;

export type Kind = "series" | "movie";
export type NextEpisode = { season: number; number: number; name: string; airdate: string };
export type Info = {
  imdbId: string;
  kind: Kind;
  title: string;
  year: string;
  poster: string | null;
  genre: string | null;
  plot: string | null;
  runtime: string | null;
  imdbRating: string | null;
  totalSeasons: number | null;
  network: string | null;
  /** TVmaze's id for the show: the app reads its episode list straight from TVmaze (no key needed). */
  tvmazeId: number | null;
  /** TVmaze: "Running", "Ended", "To Be Determined"… */
  status: string | null;
  nextEpisode: NextEpisode | null;
  fetchedAt: string;
};
/** A list someone kept before Marquee, waiting for them. It stays here on the server until they say it's theirs. */
export type StarterItem = {
  imdbId: string; // or "own-…" when we couldn't tell which title was meant
  kind: Kind;
  title: string;
  year: string;
  poster: string | null;
  imdbRating: string | null;
  list: "watching" | "upcoming" | "want" | "paused" | "watched";
  aka?: string;
  channel?: string;
  people?: string[];
  notes?: string;
  at?: { season?: number; episode?: number };
  check?: boolean;
};
export type Starter = { name: string; people: string[]; items: StarterItem[] };
/** Who claimed it, and whether all of it has arrived. */
type Claim = { by: string; done: boolean };
const claimOf = (ctx: Context) => ctx.data.get<Claim>("info", "starter-claim");

export type Episode = { number: number; title: string; released: string | null };

const value = (v: unknown) => (typeof v === "string" && v && v !== "N/A" ? v : null);
/** OMDb posters come small; ask Amazon's image server for a sharper one. */
const sharp = (url: string | null) => (url ? url.replace(/\._V1_.*\.jpg$/, "._V1_SX600.jpg") : null);
const isImdbId = (s: string) => /^tt\d{5,10}$/.test(s);

async function omdb(params: Record<string, string>) {
  const res = await fetch(`${OMDB}?${new URLSearchParams(params)}`);
  if (res.status === 409) throw new Error("The OMDb key isn't set yet: add it on the app page under Connections");
  if (!res.ok) throw new Error(`OMDb answered ${res.status}`);
  const data = (await res.json()) as Record<string, unknown>;
  if (data.Response === "False") return null;
  return data;
}

async function tvmaze(imdbId: string) {
  try {
    const found = await fetch(`${TVMAZE}/lookup/shows?imdb=${imdbId}`);
    if (!found.ok) return null;
    const show = (await found.json()) as { id: number };
    const res = await fetch(`${TVMAZE}/shows/${show.id}?embed=nextepisode`);
    if (!res.ok) return null;
    return (await res.json()) as {
      id: number;
      status?: string;
      network?: { name?: string } | null;
      webChannel?: { name?: string } | null;
      _embedded?: { nextepisode?: { season: number; number: number; name: string; airdate: string } };
    };
  } catch {
    return null; // TVmaze is a nice-to-have
  }
}

/** Looks a title up on both services and saves it to the cache. */
async function lookUp(ctx: Context, imdbId: string): Promise<Info | null> {
  const o = await omdb({ i: imdbId, plot: "short" });
  if (!o) return null;
  const kind: Kind = o.Type === "series" ? "series" : "movie";
  const t = kind === "series" ? await tvmaze(imdbId) : null;
  const next = t?._embedded?.nextepisode;
  const info: Info = {
    imdbId,
    kind,
    title: value(o.Title) ?? "Untitled",
    year: value(o.Year) ?? "",
    poster: sharp(value(o.Poster)),
    genre: value(o.Genre),
    plot: value(o.Plot),
    runtime: value(o.Runtime),
    imdbRating: value(o.imdbRating),
    totalSeasons: Number(o.totalSeasons) || null,
    network: t?.network?.name ?? t?.webChannel?.name ?? null,
    tvmazeId: t?.id ?? null,
    status: t?.status ?? null,
    nextEpisode: next ? { season: next.season, number: next.number, name: next.name, airdate: next.airdate } : null,
    fetchedAt: new Date().toISOString(),
  };
  await ctx.data.set("info", imdbId, info);
  return info;
}

// Shows cached before TVmaze ids were kept are refreshed once to pick one up.
const stale = (info: Partial<Info>) =>
  !info.fetchedAt || Date.now() - Date.parse(info.fetchedAt) > FRESH_DAYS * DAY || (info.kind === "series" && info.tvmazeId === undefined);
const fail = (e: unknown, status = 502) => Response.json({ message: e instanceof Error ? e.message : "Couldn't look that up" }, { status });

export default {
  requests: route({
    /** Is a list waiting for this person? Only its name and size, until they claim it. */
    "GET /starter": async (_req, ctx) => {
      const claim = await claimOf(ctx);
      const theirs = !!ctx.user && claim?.by === ctx.user.id;
      if (!ctx.user || (claim && (claim.done || !theirs))) return Response.json(null);
      return Response.json({ name: starter.name, count: starter.items.length, started: theirs });
    },
    /** "That's mine": hands the list over to the first person who says so, and nobody else. */
    "POST /starter": async (_req, ctx) => {
      if (!ctx.user) return fail(new Error("Sign in first"), 401);
      const claim = await claimOf(ctx);
      if (claim && claim.by !== ctx.user.id) return fail(new Error("Someone else already brought this list in"), 403);
      if (!claim) await ctx.data.set("info", "starter-claim", { by: ctx.user.id, done: false });
      return Response.json(starter);
    },
    "POST /starter/done": async (_req, ctx) => {
      const claim = await claimOf(ctx);
      if (!ctx.user || claim?.by !== ctx.user.id) return fail(new Error("That list isn't yours"), 403);
      await ctx.data.set("info", "starter-claim", { by: claim.by, done: true });
      return Response.json({ done: true });
    },

    /** Search by title (or paste an IMDb id like tt7660850). Shows and movies only. */
    "GET /search": async (req) => {
      const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
      if (q.length < 2) return Response.json([]);
      try {
        if (isImdbId(q)) {
          const o = await omdb({ i: q });
          return Response.json(o ? [{ imdbId: q, title: value(o.Title), year: value(o.Year) ?? "", kind: o.Type === "series" ? "series" : "movie", poster: sharp(value(o.Poster)) }] : []);
        }
        const o = await omdb({ s: q });
        // OMDb's search wants near-exact words ("Dune Part Two" misses "Dune: Part Two"); fall back to its best match.
        if (!o) {
          const best = await omdb({ t: q });
          return Response.json(
            best && (best.Type === "series" || best.Type === "movie")
              ? [{ imdbId: best.imdbID, title: value(best.Title), year: value(best.Year) ?? "", kind: best.Type, poster: sharp(value(best.Poster)) }]
              : [],
          );
        }
        const items = ((o?.Search as Record<string, unknown>[] | undefined) ?? [])
          .filter((r) => r.Type === "series" || r.Type === "movie")
          .map((r) => ({ imdbId: r.imdbID, title: value(r.Title), year: value(r.Year) ?? "", kind: r.Type, poster: sharp(value(r.Poster)) }));
        return Response.json(items);
      } catch (e) {
        return fail(e);
      }
    },

    /** One title, from the cache when it's fresh. */
    "GET /titles/:id": async (_req, ctx) => {
      const id = ctx.params.id!;
      if (!isImdbId(id)) return fail(new Error("Not an IMDb id"), 400);
      const cached = await ctx.data.get<Info>("info", id);
      if (cached && !stale(cached)) return Response.json(cached);
      try {
        const info = await lookUp(ctx, id);
        return info ? Response.json(info) : fail(new Error("OMDb doesn't know that title"), 404);
      } catch (e) {
        return cached ? Response.json(cached) : fail(e); // a stale answer beats none
      }
    },

    /** Several at once, for lists: cached answers, refreshing a few stale ones per call. */
    "POST /titles": async (req, ctx) => {
      const { ids } = (await req.json()) as { ids?: unknown };
      const wanted = (Array.isArray(ids) ? ids : []).filter((i): i is string => typeof i === "string" && isImdbId(i)).slice(0, 50);
      if (!wanted.length) return Response.json({});
      const page = await ctx.data.query<Info>("info", { where: { imdbId: { in: wanted } }, limit: 50 });
      const out: Record<string, Info> = Object.fromEntries(page.items.map((i) => [i.imdbId, i]));
      const todo = wanted.filter((id) => !out[id] || stale(out[id]!)).slice(0, 3);
      for (const id of todo) {
        try {
          const info = await lookUp(ctx, id);
          if (info) out[id] = info;
        } catch {}
      }
      return Response.json(out);
    },

    /** A season's episodes (titles and air dates), cached for a week. */
    "GET /titles/:id/seasons/:n": async (_req, ctx) => {
      const id = ctx.params.id!;
      const n = Number(ctx.params.n);
      if (!isImdbId(id) || !Number.isInteger(n) || n < 1 || n > 100) return fail(new Error("Bad season"), 400);
      const key = `${id}-s${n}`;
      const cached = await ctx.data.get<{ episodes: Episode[]; fetchedAt: string }>("info", key);
      if (cached && Date.now() - Date.parse(cached.fetchedAt) < 7 * DAY) return Response.json(cached.episodes);
      try {
        const o = await omdb({ i: id, Season: String(n) });
        const episodes: Episode[] = ((o?.Episodes as Record<string, unknown>[] | undefined) ?? []).map((e) => ({
          number: Number(e.Episode),
          title: value(e.Title) ?? `Episode ${e.Episode}`,
          released: value(e.Released),
        }));
        await ctx.data.set("info", key, { episodes, fetchedAt: new Date().toISOString() });
        return Response.json(episodes);
      } catch (e) {
        return cached ? Response.json(cached.episodes) : fail(e);
      }
    },
  }),
} satisfies Server;
