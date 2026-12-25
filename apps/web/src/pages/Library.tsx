import { CARD_NOTCH, CARD_SIZES } from "@euclid/contracts";
import { CardFrame, localDate } from "@euclid/shell-kit/card";
import { Plus, Search, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, isAdmin, type App } from "../api";
import { Notice, Spinner } from "../components";
import { AppIcon, designOf, DesignIcon } from "../icon";
import { Link, navigate } from "../router";
import { useDrafts, useWorkspace, Workspace } from "../shell";
import { lastOpened, sourceLabel } from "../versions";

// The web's home (the Workspace): a greeting, any drafts waiting for you, your apps as their live cards (ADR-029)
// with the icon in each card's notch, and an activity column with how to build more.

type Card = { html: string; data: unknown };
const CARD_W = 232;
const ZOOM = CARD_W / CARD_SIZES.wide.width;

export function Library() {
  const { account, apps, error } = useWorkspace();
  const drafts = useDrafts();
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [query, setQuery] = useState("");

  useEffect(() => {
    // Cards are a bonus: without them the library shows each app's mark instead.
    api.cards(localDate()).then(
      async ({ cards: list }) => {
        const loaded = await Promise.all(list.map((c) => api.cardHtml(c.deploymentId).then((html) => [c.appId, { html, data: c.data }] as const, () => null)));
        setCards(Object.fromEntries(loaded.filter((x): x is readonly [string, Card] => !!x)));
      },
      () => {},
    );
  }, []);

  const opened = lastOpened();
  const sort = (list: App[]) =>
    [...list].sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || Number(!!cards[b.id]) - Number(!!cards[a.id]) || a.name.localeCompare(b.name));
  const match = (a: App) => a.name.toLowerCase().includes(query.trim().toLowerCase());
  const owned = apps ? sort(apps.owned).filter(match) : [];
  const shared = apps ? sort(apps.shared).filter(match) : [];
  const hour = new Date().getHours();
  const greeting = hour < 5 ? "Up late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = account.displayName?.split(" ")[0];

  return (
    <Workspace>
      <div className="mx-auto flex max-w-[1240px] flex-col gap-8 px-5 py-7 sm:px-9 xl:flex-row">
        <div className="min-w-0 flex-1 space-y-7">
          <header className="flex flex-wrap items-end gap-4">
            <div className="flex-1">
              <p className="text-sm font-medium text-muted">{new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
              <h1 className="text-[34px] leading-tight font-extrabold tracking-[-0.03em]">
                {greeting}
                {first ? `, ${first}` : ""}
              </h1>
            </div>
            <label className="flex h-10 w-64 items-center gap-2 rounded-xl bg-tile px-3 ring-1 ring-line focus-within:ring-2 focus-within:ring-brand">
              <Search className="size-4 text-muted" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
            </label>
          </header>

          {drafts.slice(0, 2).map((app) => (
            <DraftBanner key={app.id} app={app} />
          ))}

          {error && <Notice tone="error">{error}</Notice>}
          {!apps && !error && <Spinner />}
          {apps && (
            <>
              <section className="space-y-4">
                <div className="flex items-baseline gap-3">
                  <h2 className="text-[17px] font-bold">Your apps</h2>
                  <span className="text-[13px] text-muted">{apps.owned.length}</span>
                </div>
                {apps.owned.length === 0 ? (
                  <Notice>
                    <p className="font-semibold">No apps yet.</p>
                    <p className="mt-1 text-muted">Ask Claude to build one: see "Build with Claude".</p>
                  </Notice>
                ) : (
                  <ul className="grid grid-cols-[repeat(auto-fill,232px)] gap-x-6 gap-y-7">
                    {owned.map((app) => (
                      <li key={app.id}>
                        <Tile app={app} card={cards[app.id]} me={account.id} />
                      </li>
                    ))}
                    {!query && (
                      <li>
                        <a href="#build" className="grid h-[156px] w-[232px] place-items-center rounded-[20px] border-2 border-dashed border-line text-sm font-semibold text-muted transition hover:border-brand/40 hover:text-brand">
                          <span className="flex flex-col items-center gap-1.5">
                            <Plus className="size-5" /> New app
                          </span>
                        </a>
                      </li>
                    )}
                  </ul>
                )}
              </section>
              {shared.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-baseline gap-3">
                    <h2 className="text-[17px] font-bold">Shared with you</h2>
                    <span className="text-[13px] text-muted">{apps.shared.length}</span>
                  </div>
                  <ul className="grid grid-cols-[repeat(auto-fill,232px)] gap-x-6 gap-y-7">
                    {shared.map((app) => (
                      <li key={app.id}>
                        <Tile app={app} card={cards[app.id]} me={account.id} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        <aside className="w-full shrink-0 space-y-5 xl:w-[340px]">
          <Activity />
          <BuildWithClaude />
        </aside>
      </div>
    </Workspace>
  );
}

/** A draft waiting for you, front and center: try it (with test data) or make it live. */
function DraftBanner({ app }: { app: App }) {
  const d = app.pendingDeployment!;
  const [busy, setBusy] = useState<string | null>(null);
  const { reload } = useWorkspace();
  const makeLive = async () => {
    setBusy("Making it live");
    try {
      await api.promote(app.id, d.id);
      reload();
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-[20px] bg-gradient-to-r from-brand to-[color-mix(in_srgb,var(--brand)_75%,#f59e0b)] px-5 py-4 text-white shadow-[0_14px_30px_-18px_var(--brand)]">
      <AppIcon app={app} size={44} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-bold">
          <Sparkles className="size-4" /> {app.name} version {d.number} is ready to try
        </p>
        <p className="truncate text-[13px] opacity-85">
          {d.message ? `"${d.message}"` : "No description"} {sourceLabel(d.createdVia) && `· ${sourceLabel(d.createdVia)}`}
        </p>
      </div>
      <button
        onClick={() => navigate(d.status === "ready" ? `/apps/${app.id}/preview/${d.id}` : `/apps/${app.id}`)}
        className="h-9 rounded-[10px] bg-white px-4 text-sm font-bold text-brand transition hover:brightness-95"
      >
        {d.status === "ready" ? "Try it" : "Build and try"}
      </button>
      {d.status === "ready" && (
        <button onClick={makeLive} disabled={!!busy} className="h-9 rounded-[10px] bg-white/20 px-4 text-sm font-semibold transition hover:bg-white/30">
          {busy ?? "Make live"}
        </button>
      )}
    </div>
  );
}

/** One app: its card (or its mark on a wash of its color), its icon in the notch, and a line about it. */
function Tile({ app, card, me }: { app: App; card?: Card; me: string }) {
  const { errors } = useWorkspace();
  const { width, height } = CARD_SIZES.wide;
  const notch = CARD_NOTCH.wide;
  const admin = isAdmin(app.role);
  const errs = errors[app.id]?.length ?? 0;
  const status = !app.liveDeploymentId
    ? { text: "Not live yet", tone: "text-muted" }
    : app.pendingDeployment && admin
      ? { text: "New version", tone: "font-semibold text-brand" }
      : errs
        ? { text: `${errs} error${errs > 1 ? "s" : ""}`, tone: "font-semibold text-red-600" }
        : { text: app.role === "owner" ? `Version ${app.liveDeploymentNumber}` : "Shared with you", tone: "text-muted" };

  return (
    <div style={{ width: CARD_W }} className={app.liveDeploymentId ? "" : "opacity-60"}>
      <div className="relative transition duration-200 hover:-translate-y-0.5" style={{ height: height * ZOOM }}>
        <Link to={`/apps/${app.id}`} aria-label={app.name} className="block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
          <div style={{ zoom: ZOOM }}>
            {card ? <CardFrame html={card.html} data={card.data} size="wide" me={me} icon={<span />} /> : <Poster app={app} width={width} height={height} notch={notch} />}
          </div>
        </Link>
        <button
          type="button"
          aria-label={admin ? `${app.name} settings` : app.name}
          onClick={() => navigate(admin ? `/apps/${app.id}/manage` : `/apps/${app.id}`)}
          className="absolute right-0 bottom-0 transition hover:scale-105 active:scale-95"
        >
          <AppIcon app={app} size={Math.round((notch - 7) * ZOOM)} />
        </button>
      </div>
      <div className="mt-2.5 flex items-baseline gap-2 px-0.5">
        <span className="truncate text-[15px] font-bold">{app.name}</span>
        <span className={`shrink-0 text-xs ${status.tone}`}>{status.text}</span>
        {admin && (
          <Link to={`/apps/${app.id}/manage`} className="ml-auto shrink-0 text-xs font-medium text-muted hover:text-brand">
            Manage
          </Link>
        )}
      </div>
    </div>
  );
}

/** For apps without a card: the icon's mark, big, on a wash of its own colors, in the card's notched shape. */
function Poster({ app, width, height, notch }: { app: App; width: number; height: number; notch: number }) {
  const design = designOf(app);
  const base = design.fill.kind === "gradient" ? design.fill.to : design.fill.color;
  return (
    <div
      className="grid place-items-center bg-tile"
      style={{
        width,
        height,
        clipPath: `path('${notchedCard(width, height, 28, notch)}')`,
        backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${base} 28%, transparent), color-mix(in srgb, ${base} 8%, transparent))`,
      }}
    >
      <DesignIcon design={{ ...design, markColor: base, layout: "center", size: 0.62 }} size={height * 0.5} markOnly />
    </div>
  );
}

function notchedCard(w: number, h: number, r: number, n: number, q = 11) {
  return [
    `M${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w} ${r} V${h - n - q} A${q} ${q} 0 0 1 ${w - q} ${h - n}`,
    `H${w - n + q} A${q} ${q} 0 0 0 ${w - n} ${h - n + q} V${h - q} A${q} ${q} 0 0 1 ${w - n - q} ${h}`,
    `H${r} A${r} ${r} 0 0 1 0 ${h - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`,
  ].join(" ");
}

/** What happened across your apps, newest first: versions, drafts, errors. */
function Activity() {
  const { apps, versions, errors } = useWorkspace();
  const items = useMemo(() => {
    const all = apps ? apps.owned.concat(apps.shared) : [];
    const byId = new Map(all.map((a) => [a.id, a]));
    const out: { app: App; at: number; text: React.ReactNode; tone?: string }[] = [];
    for (const [id, list] of Object.entries(versions)) {
      const app = byId.get(id);
      if (!app) continue;
      for (const d of list.slice(0, 3)) {
        const at = Date.parse(d.createdAt);
        if (d.live) out.push({ app, at, text: <>Version {d.number} of <b>{app.name}</b> is live</> });
        else if (d.status === "failed") out.push({ app, at, text: <>Version {d.number} of <b>{app.name}</b> didn't build</>, tone: "text-red-600" });
        else if (app.pendingDeployment?.id === d.id) out.push({ app, at, text: <><b>{app.name}</b> version {d.number} is ready to try</>, tone: "text-brand" });
      }
    }
    for (const [id, list] of Object.entries(errors)) {
      const app = byId.get(id);
      if (!app || !list.length) continue;
      const latest = list.reduce((a, b) => (a.lastSeen > b.lastSeen ? a : b));
      out.push({
        app,
        at: Date.parse(latest.lastSeen),
        text: (
          <>
            <b>{app.name}</b> hit {list.length} error{list.length > 1 ? "s" : ""}: <span className="font-mono text-[12px]">{latest.message.slice(0, 60)}</span>
          </>
        ),
        tone: "text-red-600",
      });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 7);
  }, [apps, versions, errors]);

  return (
    <section className="rounded-[20px] bg-tile p-5 ring-1 ring-line">
      <h2 className="mb-1 text-[15px] font-bold">Activity</h2>
      {items.length === 0 ? (
        <p className="py-3 text-sm text-muted">Nothing yet. New versions and problems show up here.</p>
      ) : (
        <ul>
          {items.map((it, i) => (
            <li key={i} className="flex gap-3 border-t border-line py-3 first:border-0">
              <Link to={`/apps/${it.app.id}/manage`} className="shrink-0">
                <AppIcon app={it.app} size={30} />
              </Link>
              <div className="min-w-0 text-sm leading-snug">
                <p className={it.tone}>{it.text}</p>
                <p className="mt-0.5 text-xs text-muted">{ago(it.at)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BuildWithClaude() {
  const mcp = `${location.origin}/mcp`;
  const [copied, setCopied] = useState(false);
  return (
    <section id="build" className="scroll-mt-6 rounded-[20px] bg-[#1d1714] p-5 text-[#f3ece6]">
      <h2 className="text-[15px] font-bold">Build with Claude</h2>
      <p className="mt-1.5 text-[13px] leading-snug opacity-70">Add Euclid to Claude as a connector, then say what you want. It builds the app, puts it live and shares it.</p>
      <button
        onClick={() => {
          navigator.clipboard.writeText(mcp).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="mt-3 block w-full rounded-xl bg-[#2a221d] px-3 py-2.5 text-left font-mono text-[12.5px] break-all text-[#f8c9a8] transition hover:bg-[#33291f]"
      >
        {copied ? "Copied" : mcp}
      </button>
      <p className="mt-3 text-[12px] opacity-60">
        Or on your computer: <span className="font-mono">euclid create "My App"</span>, then edit with Claude Code or the desktop app.
      </p>
    </section>
  );
}

function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  return `${Math.round(s / 86400)} days ago`;
}
