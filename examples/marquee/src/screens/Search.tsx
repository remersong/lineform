// Find a show or movie and put it on a list in one tap. Already-added titles say which list they're on.
import { euclid } from "@euclid/sdk";
import { Sheet, useToast } from "@euclid/ui";
import { Search as SearchIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMarquee } from "../App";
import { addTitle, LISTS, moveTo, search, type List, type SearchResult } from "../data";
import { Poster } from "../ui";

export function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { entries } = useMarquee();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const onList = new Map((entries.items ?? []).map((e) => [e.imdbId, e.list]));

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 350);
    else {
      setQ("");
      setResults(null);
      setChosen(null);
    }
  }, [open]);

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
    euclid.haptics.notification("success");
    setChosen(null);
    try {
      // Already on a list: move it, keeping its rating, progress and dates.
      const existing = entries.items?.find((e) => e.imdbId === r.imdbId);
      // The result's label changes to the list at once; no toast needed.
      await (existing ? moveTo(existing, list) : addTitle(r, list));
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} detents={[0.93]} label="Find a show or movie">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 px-4 pt-1 pb-3">
          <label className="flex h-11 flex-1 items-center gap-2 rounded-2xl bg-raise px-3.5">
            <SearchIcon size={18} className="text-muted" />
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Shows and movies"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-muted"
            />
            {q && (
              <button aria-label="Clear" onClick={() => setQ("")} className="text-muted">
                <X size={18} />
              </button>
            )}
          </label>
          <button onClick={onClose} className="px-1 text-[17px] text-gold">
            Done
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
          {error && <p className="px-1 py-6 text-center text-muted">{error}</p>}
          {results?.length === 0 && !error && <p className="px-1 py-6 text-center text-muted">Nothing called "{q.trim()}"</p>}
          {searching && <p className="px-6 py-10 text-center text-muted">Looking…</p>}
          {!results && !error && !searching && <p className="px-6 py-10 text-center text-muted">Search for anything: a show you're watching, a movie someone mentioned, an old favorite.</p>}
          <ul>
            {results?.map((r) => {
              const list = onList.get(r.imdbId);
              const open = chosen === r.imdbId;
              return (
                <li key={r.imdbId} className="border-b border-white/[0.06] last:border-0">
                  <button onClick={() => setChosen(open ? null : r.imdbId)} className="flex w-full items-center gap-3.5 py-2.5 text-left">
                    <Poster src={r.poster} title={r.title} width={46} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16.5px] font-semibold">{r.title}</p>
                      <p className="text-[13.5px] text-muted">
                        {r.kind === "series" ? "TV series" : "Movie"} · {r.year}
                      </p>
                    </div>
                    {list && <span className="text-[13px] font-semibold text-gold">{LISTS.find((l) => l.id === list)!.label}</span>}
                  </button>
                  {open && (
                    <div className="grid grid-cols-3 gap-2 pb-3">
                      {LISTS.map((l) => (
                        <button
                          key={l.id}
                          onClick={() => add(r, l.id)}
                          className={`h-11 rounded-xl text-[14px] font-semibold active:scale-[0.97] ${list === l.id ? "bg-gold text-black" : "bg-raise text-ink"}`}
                        >
                          {l.label}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Sheet>
  );
}
