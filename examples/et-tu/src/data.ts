// Everything Et Tu saves, and everything worked out from it. Everyone in the app is a friend, so what's shared is shared
// with all of them.
import { lineform, type Doc } from "@lineform/sdk";
import { useLineform, useLive, useMembers } from "@lineform/sdk/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { lookFor, type Look } from "./art";
import { samePlace, walkMinutes, type Found, type Place, type PlaceRef, type Spot } from "./places";

/** `at` is when it was eaten. `score` is 0.5 to 5 in halves. */
export type WrapDoc = { place: PlaceRef; score: number; notes?: string[]; text?: string; price?: number | null; at: string; /** Another place this one beat, or lost to. */ beat?: string; lostTo?: string };
export type LoggedWrap = Doc<WrapDoc>;
/** Someone's getting a wrap, and who's in. */
export type Run = Doc<{ place: PlaceRef; at: string }>;
/** What people know about a place: does it have one? */
type Intel = Doc<{ place: PlaceRef; has: boolean }>;
export type Prefs = { mode?: "here" | "spot"; spot?: Spot; recent?: Spot[] };
// Ids are shared by everyone in the app, so these carry whose they are.
const mine = (id: string) => `${id}_${lineform.user.id}`;
const KEEP = 40; // places remembered from the last search (documents hold 64 KB)

export const SCORES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;
const VERDICTS: Record<string, string> = {
  "0.5": "Et tu, wrap?",
  "1": "A betrayal",
  "1.5": "Soggy and sorry",
  "2": "Desk lunch",
  "2.5": "It was food",
  "3": "Solid wrap",
  "3.5": "Would go back",
  "4": "Really good",
  "4.5": "Telling everyone",
  "5": "Hail Caesar!",
};
export const verdict = (score: number) => VERDICTS[String(score)] ?? "Solid wrap";
export const moodOf = (score: number) => score / 5;
export const NOTES = {
  good: ["Crispy chicken", "Crunchy romaine", "Good croutons", "Loads of parm", "Tight roll", "Huge"],
  bad: ["Soggy", "Drowned in dressing", "Dry", "Cold chicken", "Fell apart", "Tiny"],
};

export function roman(n: number) {
  let out = "";
  for (const [v, s] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) {
    while (n >= v) {
      out += s;
      n -= v;
    }
  }
  return out;
}

/** A whole collection, live, newest first. Changes show at once and are put back if saving fails. */
function useAll<T>(collection: string, most = 400) {
  const { ready } = useLineform();
  const [items, setItems] = useState<Doc<T>[] | null>(null);
  const load = useCallback(async () => {
    const all: Doc<T>[] = [];
    let cursor: string | undefined;
    do {
      const page = await lineform.data.query<T>(collection, { orderBy: "-createdAt", limit: 100, cursor });
      all.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && all.length < most);
    setItems(all);
  }, [collection, most]);
  const refresh = useCallback(() => void load().catch(() => setItems((i) => i ?? [])), [load]);
  useEffect(() => {
    if (ready) refresh();
  }, [ready, refresh]);
  useLive([collection], refresh);
  /** Show `change` now, do `save`, then settle on what's really stored. */
  const now = useCallback(
    async <R,>(change: (items: Doc<T>[]) => Doc<T>[], save: () => Promise<R>): Promise<R> => {
      setItems((i) => change(i ?? []));
      try {
        return await save();
      } finally {
        refresh();
      }
    },
    [refresh],
  );
  return { items, now, load };
}
const draft = <T,>(id: string, fields: T): Doc<T> => {
  const at = new Date().toISOString();
  return { ...fields, id, ownerId: lineform.user.id, createdAt: at, updatedAt: at } as Doc<T>;
};
/** Ids we choose can be at most 64 characters, and place ids can be long. */
const short = (s: string) => {
  let a = 5381;
  let b = 52711;
  for (const c of s) {
    a = (a * 33) ^ c.charCodeAt(0);
    b = (b * 31) ^ c.charCodeAt(0);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
};

export type Person = { id: string; name: string; isYou: boolean; look: Look };
/** What friends know about one place. */
export type Known = { wraps: LoggedWrap[]; average: number | null; has: boolean; hasnt: boolean; people: Person[] };

function useStore() {
  const { ready } = useLineform();
  const members = useMembers();
  const wraps = useAll<WrapDoc>("wraps", 1000);
  const cheers = useAll<{ wrapId: string }>("cheers", 1000);
  const comments = useAll<{ wrapId: string; text: string }>("comments", 1000);
  const runs = useAll<{ place: PlaceRef; at: string }>("runs", 100);
  const joins = useAll<{ runId: string }>("joins");
  const intel = useAll<{ place: PlaceRef; has: boolean }>("intel");
  const profiles = useAll<Look>("profiles");
  const saved = useAll<{ place: PlaceRef }>("saved");
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [last, setLast] = useState<Found | null>(null);
  useEffect(() => {
    if (!ready) return;
    const last = lineform.data.get<Found>("prefs", mine("last")).then((l) => l?.at && setLast({ at: l.at, open: l.open ?? [], unknown: l.unknown ?? [], source: l.source, holiday: l.holiday, when: l.when }), () => {});
    const where = lineform.data.get<Prefs>("prefs", mine("where")).catch(() => null);
    void Promise.all([where, last]).then(([p]) => setPrefs(p ?? {}));
  }, [ready]);

  const me = ready ? lineform.user.id : "";
  const people = useMemo(() => {
    const looks = new Map((profiles.items ?? []).map((p) => [p.ownerId, p]));
    return (members ?? []).map((m): Person => {
      const own = looks.get(m.id);
      return { id: m.id, name: m.name, isYou: m.isYou, look: own ? { tortilla: own.tortilla, topper: own.topper } : lookFor(m.id) };
    });
  }, [members, profiles.items]);
  const person = useCallback((id: string): Person => people.find((p) => p.id === id) ?? { id, name: "Someone", isYou: id === me, look: lookFor(id) }, [people, me]);

  const all = useMemo(() => [...(wraps.items ?? [])].sort((a, b) => b.at.localeCompare(a.at)), [wraps.items]);

  const known = useCallback(
    (place: PlaceRef): Known => {
      const here = all.filter((w) => samePlace(w.place, place));
      const reports = (intel.items ?? []).filter((i) => samePlace(i.place, place)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      // Eating one there settles it, unless someone has since found it's gone.
      const gone = reports[0] && !reports[0].has && !(here[0] && here[0].at > reports[0].createdAt);
      return {
        wraps: here,
        average: here.length ? here.reduce((n, w) => n + w.score, 0) / here.length : null,
        has: !gone && (here.length > 0 || !!reports[0]?.has),
        hasnt: !!gone,
        people: [...new Set(here.map((w) => w.ownerId))].map(person),
      };
    },
    [all, intel.items, person],
  );

  /** Best places, by average; when two are close, whichever won head to head goes first. */
  const best = useMemo(() => {
    const groups: { place: PlaceRef; wraps: LoggedWrap[] }[] = [];
    for (const w of all) {
      const g = groups.find((x) => samePlace(x.place, w.place));
      if (g) g.wraps.push(w);
      else groups.push({ place: w.place, wraps: [w] });
    }
    return groups
      .map((g) => {
        const average = g.wraps.reduce((n, w) => n + w.score, 0) / g.wraps.length;
        const wins = all.filter((w) => (w.beat && samePlace(w.place, g.place)) || w.lostTo === g.place.id).length;
        const losses = all.filter((w) => (w.lostTo && samePlace(w.place, g.place)) || w.beat === g.place.id).length;
        return { ...g, average, order: average + Math.max(-0.45, Math.min(0.45, (wins - losses) * 0.15)) };
      })
      .sort((a, b) => b.order - a.order || b.wraps.length - a.wraps.length);
  }, [all]);

  const actions = useMemo(
    () => ({
      async log(w: WrapDoc, editing?: string): Promise<LoggedWrap> {
        if (editing) return wraps.now((i) => i.map((x) => (x.id === editing ? { ...x, ...w } : x)), () => lineform.data.update<WrapDoc>("wraps", editing, w));
        return wraps.now((i) => [draft("new", w), ...i], () => lineform.data.insert<WrapDoc>("wraps", w));
      },
      unlog: (id: string) => wraps.now((i) => i.filter((x) => x.id !== id), () => lineform.data.remove("wraps", id)),
      duel: (id: string, result: { beat?: string; lostTo?: string }) => wraps.now((i) => i.map((x) => (x.id === id ? { ...x, ...result } : x)), () => lineform.data.update("wraps", id, result)),
      cheer(wrapId: string, on: boolean) {
        const id = `${short(wrapId)}-${lineform.user.id}`;
        return cheers.now((i) => (on ? [draft(id, { wrapId }), ...i] : i.filter((c) => c.id !== id)), () => (on ? lineform.data.set("cheers", id, { wrapId }) : lineform.data.remove("cheers", id)).then(() => {}));
      },
      comment: (wrapId: string, text: string) => comments.now((i) => [draft("new", { wrapId, text }), ...i], () => lineform.data.insert("comments", { wrapId, text })),
      uncomment: (id: string) => comments.now((i) => i.filter((c) => c.id !== id), () => lineform.data.remove("comments", id)),
      startRun: (place: PlaceRef, at: string) => runs.now((i) => [draft("new", { place, at }), ...i], () => lineform.data.insert("runs", { place, at })),
      endRun: (id: string) => runs.now((i) => i.filter((r) => r.id !== id), () => lineform.data.remove("runs", id)),
      join(runId: string, on: boolean) {
        const id = `${short(runId)}-${lineform.user.id}`;
        return joins.now((i) => (on ? [draft(id, { runId }), ...i] : i.filter((j) => j.id !== id)), () => (on ? lineform.data.set("joins", id, { runId }) : lineform.data.remove("joins", id)).then(() => {}));
      },
      report(place: PlaceRef, has: boolean | null) {
        const id = `${short(place.id)}-${lineform.user.id}`;
        return intel.now((i) => (has === null ? i.filter((x) => x.id !== id) : [draft(id, { place, has }), ...i.filter((x) => x.id !== id)]), () => (has === null ? lineform.data.remove("intel", id) : lineform.data.set("intel", id, { place, has })).then(() => {}));
      },
      save(place: PlaceRef, on: boolean) {
        const id = short(place.id);
        return saved.now((i) => (on ? [draft(id, { place }), ...i] : i.filter((s) => s.id !== id)), () => (on ? lineform.data.set("saved", id, { place }) : lineform.data.remove("saved", id)).then(() => {}));
      },
      dress: (look: Look) => profiles.now((i) => [draft(lineform.user.id, look), ...i.filter((p) => p.ownerId !== lineform.user.id)], () => lineform.data.set("profiles", lineform.user.id, look)),
      remember: (f: Found) => void lineform.data.set("prefs", mine("last"), { ...f, open: f.open.slice(0, KEEP), unknown: f.unknown.slice(0, KEEP / 2) }).catch(() => {}),
      setPrefs(next: Prefs) {
        setPrefs(next);
        void lineform.data.set("prefs", mine("where"), next).catch(() => {});
      },
    }),
    [wraps.now, cheers.now, comments.now, runs.now, joins.now, intel.now, saved.now, profiles.now],
  );

  const reload = useCallback(() => Promise.all([wraps, cheers, comments, runs, joins, intel, profiles].map((c) => c.load())), [wraps.load, cheers.load, comments.load, runs.load, joins.load, intel.load, profiles.load]);

  return {
    me,
    ready: !!prefs && !!wraps.items && !!members,
    people,
    person,
    wraps: all,
    cheersFor: (id: string) => (cheers.items ?? []).filter((c) => c.wrapId === id).map((c) => c.ownerId),
    commentsFor: (id: string) => (comments.items ?? []).filter((c) => c.wrapId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    // A run is over an hour after it starts.
    runs: (runs.items ?? []).filter((r) => Date.parse(r.at) > Date.now() - 3600_000).sort((a, b) => a.at.localeCompare(b.at)),
    joinedBy: (runId: string) => (joins.items ?? []).filter((j) => j.runId === runId).map((j) => j.ownerId),
    saved: saved.items ?? [],
    prefs: prefs ?? {},
    last,
    known,
    best,
    reload,
    ...actions,
  };
}
export type Store = ReturnType<typeof useStore>;
const StoreContext = createContext<Store | null>(null);
export const StoreProvider = StoreContext.Provider;
export { useStore };
export const useEtTu = () => useContext(StoreContext)!;

export type Listed = Place & { known: Known };
/** What friends know, laid over what the map says: confirmed spots are certain, and duds disappear. */
export function withIntel(found: Found, known: Store["known"]) {
  const add = (p: Place): Listed => {
    const k = known(p);
    return k.has ? { ...p, odds: 3, why: k.wraps.length ? "" : "A friend says they have it", known: k } : { ...p, known: k };
  };
  const open = found.open.map(add).filter((p) => !p.known.hasnt);
  const unknown = found.unknown.map(add).filter((p) => !p.known.hasnt);
  // Open, but not by the time you get there: a maybe at best.
  const late = (p: Place) => p.closesIn !== null && p.closesIn <= Math.max(5, Math.min(walkMinutes(p.meters), 35));
  return { likely: open.filter((p) => p.odds > 1 && !late(p)), maybe: open.filter((p) => p.odds === 1 || late(p)), unknown: unknown.filter((p) => p.odds > 1) };
}
