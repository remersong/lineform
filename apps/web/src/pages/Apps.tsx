// Apps: the full library. Every app you're in, once, as its live card: yours, then the ones shared with you. Find one by
// name, sort by when you last opened it or by name.
import { ChevronDown, Search } from "lucide-react";
import { useState } from "react";
import type { App } from "../api";
import { CardGrid } from "../cards";
import { Notice, Spinner } from "../components";
import { Invitations } from "../invitations";
import { isUntouched, useAllApps, useWorkspace, Workspace } from "../shell";
import { Link } from "../router";
import { openedLabel } from "./Home";
import { NeedsRating } from "./WhatsInIt";

export function Apps() {
  const { apps, error } = useWorkspace();
  const all = useAllApps();
  const [query, setQuery] = useState("");
  const [byName, setByName] = useState(false);
  const shown = all
    .filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (byName ? a.name.localeCompare(b.name) : 0));
  const untouched = apps?.owned.filter(isUntouched) ?? [];
  const sections: [string, App[]][] = [
    ["Yours", shown.filter((a) => a.role === "owner")],
    ["Shared with you", shown.filter((a) => a.role !== "owner")],
  ];
  return (
    <Workspace>
      <div className="mx-auto max-w-[1280px] px-5 py-7 sm:px-9">
        <header className="flex flex-wrap items-center gap-2.5">
          <h1 className="flex-1 text-[28px] font-extrabold tracking-[-0.03em]">Apps</h1>
          <label className="flex h-9 w-full items-center gap-2 rounded-[10px] bg-tile px-3 text-[13.5px] ring-1 ring-line focus-within:ring-2 focus-within:ring-brand sm:w-60">
            <Search className="size-[15px] text-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an app" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" />
          </label>
          <button onClick={() => setByName(!byName)} className="flex h-9 items-center gap-1.5 rounded-[10px] bg-tile px-3 text-[13px] font-semibold ring-1 ring-line" aria-label={`Sorted by ${byName ? "name" : "recent"}; change`}>
            {byName ? "Name" : "Recent"}
            <ChevronDown className="size-3.5" />
          </button>
        </header>
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        <Invitations className="mt-6 max-w-[620px]" />
        <NeedsRating apps={all} />
        {!apps && !error && <Spinner />}
        {sections.map(([label, list]) =>
          list.length ? (
            <section key={label}>
              <h2 className="mt-7 mb-3 flex items-baseline gap-2 text-[15px] font-bold">
                {label}
                <span className="text-[13px] font-medium text-muted">{list.length}</span>
              </h2>
              <CardGrid apps={list} min={210} maxCols={6} meta={openedLabel} />
            </section>
          ) : null,
        )}
        {untouched.length > 0 && !query.trim() && (
          <details className="mt-9 text-[14.5px]">
            <summary className="cursor-pointer font-semibold text-muted hover:text-ink">Started, with nothing in {untouched.length === 1 ? "it" : "them"} yet ({untouched.length})</summary>
            <ul className="mt-2 max-w-[520px]">
              {untouched.map((a) => (
                <li key={a.id}><Link to={`/apps/${a.id}/manage`} className="block rounded-[9px] px-2 py-1.5 font-medium hover:bg-surface">{a.name}</Link></li>
              ))}
            </ul>
          </details>
        )}
        {apps && all.length > 0 && shown.length === 0 && <p className="mt-8 text-sm text-muted">No app called "{query.trim()}".</p>}
      </div>
    </Workspace>
  );
}
