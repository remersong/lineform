// ⌘K (or Ctrl+K, or the search field in the bar): jump to any app, page or action by typing. Grouped results, arrow keys
// and Enter, Escape to close; before you type it shows your recent apps and the main places.
import { CornerDownLeft, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isAdmin } from "./api";
import { AppIcon } from "./icon";
import { navigate } from "./router";
import { useWorkspace } from "./shell";
import { lastOpened } from "./versions";

type Item = { id: string; group: string; label: string; hint?: string; icon?: ReactNode; keywords?: string; run: () => void };

export function CommandPalette() {
  const { apps, newApp } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const show = () => setOpen(true);
    addEventListener("keydown", key);
    addEventListener("lineform:palette", show);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("lineform:palette", show);
    };
  }, []);
  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const all = apps ? apps.owned.concat(apps.shared) : [];
    const opened = lastOpened();
    const sorted = [...all].sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || a.name.localeCompare(b.name));
    const go = (to: string) => () => navigate(to);
    const out: Item[] = sorted.map((a) => ({ id: `open-${a.id}`, group: "Apps", label: a.name, hint: "Open", icon: <AppIcon app={a} size={26} />, run: go(`/apps/${a.id}`) }));
    out.push(
      { id: "home", group: "Go to", label: "Home", keywords: "ideas activity people", run: go("/") },
      { id: "apps", group: "Go to", label: "Apps", keywords: "library all", run: go("/apps") },
      { id: "requests", group: "Go to", label: "Requests", keywords: "ask change", run: go("/requests") },
      { id: "drafts", group: "Go to", label: "Drafts", keywords: "versions try", run: go("/drafts") },
      { id: "docs", group: "Go to", label: "Docs", keywords: "help guide how ui kit data", run: go("/docs") },
      { id: "kit", group: "Go to", label: "Docs: UI kit", keywords: "components sheet navigator toggle", run: go("/docs/kit") },
      { id: "problems", group: "Go to", label: "Problems", keywords: "errors", run: go("/problems") },
      { id: "account", group: "Go to", label: "Account", keywords: "settings sign out", run: go("/account") },
      { id: "new", group: "Actions", label: "Make a new app", keywords: "create claude", run: newApp },
    );
    for (const a of sorted.filter((x) => isAdmin(x.role))) {
      out.push(
        { id: `manage-${a.id}`, group: "App pages", label: `${a.name}: app page`, keywords: "manage versions people data", icon: <AppIcon app={a} size={26} />, run: go(`/apps/${a.id}/manage`) },
        { id: `code-${a.id}`, group: "App pages", label: `${a.name}: edit code`, keywords: "editor source", icon: <AppIcon app={a} size={26} />, run: go(`/apps/${a.id}/code`) },
      );
    }
    return out;
  }, [apps, newApp]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.filter((i) => i.group !== "App pages").slice(0, 12);
    return items.filter((i) => `${i.label} ${i.keywords ?? ""}`.toLowerCase().includes(q)).slice(0, 30);
  }, [items, query]);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  if (!open) return null;
  const run = (i: Item | undefined) => {
    if (!i) return;
    setOpen(false);
    i.run();
  };
  let n = -1;
  const groups = [...new Set(results.map((r) => r.group))];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 px-4 pt-[14vh]" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-label="Search"
        className="w-full max-w-[600px] overflow-hidden rounded-2xl bg-menu shadow-[0_30px_80px_-20px_rgba(0,0,0,0.45)] ring-1 ring-line"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-14 items-center gap-3 border-b border-line px-4">
          <Search className="size-[18px] text-muted" />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="palette-results"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              else if (e.key === "ArrowDown") {
                e.preventDefault();
                setIndex((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") run(results[index]);
            }}
            placeholder="Search apps, pages and actions"
            className="h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
          />
          <kbd className="rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-muted ring-1 ring-line">esc</kbd>
        </div>
        <div id="palette-results" role="listbox" ref={list} className="max-h-[52vh] overflow-y-auto p-2">
          {results.length === 0 && <p className="px-3 py-8 text-center text-sm text-muted">Nothing matches "{query}".</p>}
          {groups.map((g) => (
            <div key={g} className="pb-1">
              <p className="px-3 pt-2 pb-1 text-[12px] font-semibold text-muted">{g}</p>
              {results
                .filter((r) => r.group === g)
                .map((r) => {
                  n++;
                  const i = n;
                  return (
                    <button
                      key={r.id}
                      role="option"
                      aria-selected={index === i}
                      data-index={i}
                      onMouseMove={() => setIndex(i)}
                      onClick={() => run(r)}
                      className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[14.5px] ${index === i ? "bg-brand/10 text-ink" : ""}`}
                    >
                      {r.icon ?? <span className="size-[26px]" />}
                      <span className="flex-1 truncate font-medium">{r.label}</span>
                      {index === i && (
                        <span className="flex items-center gap-1 text-[12px] font-semibold text-brand">
                          {r.hint ?? "Go"} <CornerDownLeft className="size-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
        <div className="flex gap-4 border-t border-line px-4 py-2.5 text-[12px] text-muted">
          <span>↑↓ to move</span>
          <span>↵ to open</span>
          <span>⌘K to close</span>
        </div>
      </div>
    </div>
  );
}
