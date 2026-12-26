// One search for everything: what's on your list (by title, friend, channel or note) comes first and opens, then
// everything else, which goes on a list in one tap. The same sheet
// finds the right title for one that was added by name.
import { lineform } from "@lineform/sdk";
import { Sheet, useNavigator, useToast } from "@lineform/ui";
import { Search as SearchIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMarquee } from "../App";
import { addByName, addTitle, find, lastSeenLabel, listLabel, LISTS, rematch, search, years, type Kind, type List, type SearchResult } from "../data";
import { Poster, RatingMark } from "../ui";
import { TitleScreen } from "./Title";

export function SearchSheet() {
  const { entries, watches, searching: adding, closeSearch: onClose } = useMarquee();
  const nav = useNavigator();
  const open = !!adding;
  const fix = adding?.fix;
  const toast = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mine = new Map((entries.items ?? []).map((e) => [e.imdbId, e]));
  const [byName, setByName] = useState<Kind | null>(null);

  useEffect(() => {
    if (adding) {
      setQ(adding.q ?? "");
      // With something already typed, the results are what you want to see, not the keyboard.
      if (!adding.q) setTimeout(() => input.current?.focus(), 350);
    } else {
      setQ("");
      setResults(null);
      setChosen(null);
      setByName(null);
      setAllOwn(false);
    }
  }, [adding]);

  // Search as you type, after a short pause; ignore answers to older queries.
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let live = true;
    setResults(null); // never leave the last search's results up to be tapped by mistake
    setSearching(true);
    const t = setTimeout(() => {
      search(query).then(
        (r) => live && (setResults(r), setError(null), setSearching(false)),
        (e: Error) => live && (setError(e.message), setSearching(false)),
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const add = async (r: SearchResult, list: List) => {
    lineform.haptics.notification("success");
    try {
      await addTitle(r, list); // the result says which list it's on at once
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const addNamed = (kind: Kind, list: List) => {
    lineform.haptics.notification("success");
    const title = q.trim();
    void addByName(title, kind, list).catch((e: Error) => toast(e.message));
    toast(`${title} is in ${listLabel(list)}`);
    onClose();
  };
  const own = !fix && q.trim().length > 1 ? find(entries.items ?? [], q) : [];
  const [allOwn, setAllOwn] = useState(false);
  const others = results?.filter((x) => fix || !own.some((e) => e.imdbId === x.imdbId));
  const show = (id: string, title: string) => {
    onClose();
    nav.push(<TitleScreen id={id} />, { title });
  };
  const use = (r: SearchResult) => {
    if (!fix) return;
    if (mine.has(r.imdbId) && r.imdbId !== fix.imdbId) return toast(`${r.title} is already on your list`);
    lineform.haptics.notification("success");
    void rematch(fix, r, watches.items ?? []).catch((e: Error) => toast(e.message));
    toast(`Now it's ${r.title}${r.year ? `, ${years(r.year)}` : ""}`);
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} detents={[0.93]} label={fix ? "Find the right title" : "Add a title"}>
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 pt-1 pb-3 pl-4" style={{ paddingRight: "max(16px, calc(var(--lineform-capsule-width, 0px) + 6px))" }}>
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl bg-raise px-3.5">
            <SearchIcon size={18} className="text-muted" />
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Your list, or anything new"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-muted"
            />
            {q && (
              <button aria-label="Clear" onClick={() => setQ("")} className="text-muted">
                <X size={18} />
              </button>
            )}
          </label>
          <button onClick={onClose} className="h-11 shrink-0 px-1 text-[17px] text-gold">
            Done
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
          {fix && <p className="px-1 pb-2 text-[15px] text-muted">Tap the one you mean by “{fix.aka ?? fix.title}”. Your notes stay with it.</p>}
          {error && <p className="px-1 py-6 text-center text-muted">{error}</p>}
          {results?.length === 0 && !own.length && !error && <p className="px-1 py-6 text-center text-muted">Nothing called "{q.trim()}"</p>}
          {own.length > 0 && (
            <section className="pb-3">
              <h2 className="px-1 pb-1 text-[15px] font-semibold text-muted">On your list</h2>
              <ul>
                {own.slice(0, allOwn ? 60 : 4).map((e) => (
                  <li key={e.id} className="border-b border-white/[0.06] last:border-0">
                    <button onClick={() => show(e.id, e.title)} className="flex w-full items-center gap-3.5 py-2.5 text-left active:opacity-70">
                      <Poster src={e.poster} title={e.title} width={46} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[16.5px] font-semibold">{e.title}</span>
                        <span className="block truncate text-[13.5px] text-muted">{[e.aka && `“${e.aka}”`, lastSeenLabel(e), e.people?.length && `with ${e.people.join(", ")}`, e.channel].filter(Boolean).join(" · ") || e.year}</span>
                      </span>
                      {e.score || e.rating ? <RatingMark e={e} size={15} /> : <span className="text-[13px] font-semibold text-gold">{listLabel(e.list)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
              {own.length > 4 && !allOwn && <button onClick={() => setAllOwn(true)} className="h-11 px-1 text-[15px] font-semibold text-gold">All {own.length} on your list</button>}
            </section>
          )}
          {own.length > 0 && !!others?.length && <h2 className="px-1 pb-1 text-[15px] font-semibold text-muted">Add something new</h2>}
          {searching && <p className={`px-6 text-center text-muted ${own.length ? "py-4" : "py-10"}`}>Looking…</p>}
          {!results && !error && !searching && <p className="px-6 py-10 text-center text-muted">Search for anything: a show you're watching, a movie someone mentioned, an old favorite.</p>}
          <ul>
            {others?.map((r) => {
              const have = mine.get(r.imdbId);
              const open = chosen === r.imdbId;
              return (
                <li key={r.imdbId} className="border-b border-white/[0.06] last:border-0">
                  <button onClick={() => (fix ? use(r) : have ? show(have.id, have.title) : setChosen(open ? null : r.imdbId))} className="flex w-full items-center gap-3.5 py-2.5 text-left">
                    <Poster src={r.poster} title={r.title} width={52} />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-[17px] leading-tight font-semibold">{r.title}</span>
                      <span className="mt-0.5 block text-[15px] text-muted">
                        {r.kind === "series" ? "Show" : "Movie"}{r.year && `, ${years(r.year)}`}
                      </span>
                    </span>
                    {have && <span className="text-[14px] font-semibold text-gold">{listLabel(have.list)}</span>}
                  </button>
                  {open && !have && <PickList onPick={(l) => add(r, l)} />}
                </li>
              );
            })}
          </ul>
          {!fix && !chosen && !searching && q.trim().length > 1 && (results || error) && (
            <div className="mt-3 rounded-2xl bg-raise/60 p-4">
              <p className="text-[16px] font-semibold">{results?.length ? "Not one of these?" : `Add “${q.trim()}” by name`}</p>
              <p className="mt-0.5 text-[14px] text-muted">{results?.length ? `Add “${q.trim()}” by name, as a` : "You can find its picture and rating later. Is it a"}</p>
              <div className="mt-2.5 flex gap-2">
                {(["series", "movie"] as const).map((k) => (
                  <button key={k} aria-pressed={byName === k} onClick={() => setByName(byName === k ? null : k)} className={`h-11 flex-1 rounded-xl text-[16px] font-semibold ${byName === k ? "bg-gold text-black" : "bg-raise"}`}>
                    {k === "series" ? "Show" : "Movie"}
                  </button>
                ))}
              </div>
              {byName && <div className="pt-2"><PickList onPick={(l) => addNamed(byName, l)} /></div>}
            </div>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function PickList({ onPick }: { onPick: (l: List) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 pb-3">
      {LISTS.map((l) => (
        <button key={l.id} onClick={() => onPick(l.id)} className="h-11 rounded-xl bg-raise text-[14px] font-semibold text-ink ring-1 ring-inset ring-white/10 active:scale-[0.97]">
          {l.label}
        </button>
      ))}
    </div>
  );
}
