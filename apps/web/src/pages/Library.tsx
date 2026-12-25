import { CARD_NOTCH, CARD_SIZES } from "@euclid/contracts";
import { CardFrame, localDate } from "@euclid/shell-kit/card";
import { ArrowUpRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, isAdmin, type App, type AppRequest } from "../api";
import { CapabilityList, Notice, Spinner } from "../components";
import { AppIcon, designOf, DesignIcon } from "../icon";
import { Link, navigate } from "../router";
import { useWorkspace, Workspace } from "../shell";
import { lastOpened } from "../versions";

// The Library: every app once. A list on the left (big icons); the selected app's own page on the right, like a
// finished app's home: Open, its live card (ADR-029) large, what's new in its maker's words, requests for it, and what
// it connects to. It opens on the app you used last. Making and changing apps lives in the Studio.

type Card = { html: string; data: unknown };
const BIG = 1.5;

export function Library() {
  const { account, apps, error } = useWorkspace();
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [query, setQuery] = useState("");
  const all = useMemo(() => {
    const opened = lastOpened();
    return (apps ? apps.owned.concat(apps.shared) : []).sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || a.name.localeCompare(b.name));
  }, [apps]);
  const [selected, setSelected] = useState<string | null>(null);
  const current = all.find((a) => a.id === selected) ?? all[0];

  useEffect(() => {
    api.cards(localDate()).then(
      async ({ cards: list }) => {
        const loaded = await Promise.all(list.map((c) => api.cardHtml(c.deploymentId).then((html) => [c.appId, { html, data: c.data }] as const, () => null)));
        setCards(Object.fromEntries(loaded.filter((x): x is readonly [string, Card] => !!x)));
      },
      () => {},
    );
  }, []);

  const shown = all.filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase()));
  const mine = shown.filter((a) => a.role === "owner");
  const shared = shown.filter((a) => a.role !== "owner");

  return (
    <Workspace bleed>
      {error && <div className="p-8"><Notice tone="error">{error}</Notice></div>}
      {!apps && !error && <div className="p-8"><Spinner /></div>}
      {apps && all.length === 0 && (
        <div className="mx-auto max-w-lg p-10 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight">No apps yet</h1>
          <p className="mt-2 text-muted">Make your first one from the Studio, with Claude or from the template.</p>
          <Link to="/studio" className="mt-5 inline-flex h-10 items-center rounded-xl bg-brand px-5 font-semibold text-white">Go to the Studio</Link>
        </div>
      )}
      {apps && current && (
        <div className="absolute inset-0 flex">
          <aside className="flex w-full shrink-0 flex-col border-r border-line bg-menu md:w-[330px]">
            <div className="p-4 pb-2">
              <label className="flex h-10 items-center gap-2 rounded-xl bg-surface px-3 text-sm focus-within:ring-2 focus-within:ring-brand">
                <Search className="size-4 text-muted" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an app" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted" />
              </label>
            </div>
            <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
              {[["Yours", mine], ["Shared with you", shared]].map(([label, list]) =>
                (list as App[]).length ? (
                  <div key={label as string} className="pt-3">
                    <p className="px-3 pb-1.5 text-[12px] font-semibold text-muted">{label as string}</p>
                    {(list as App[]).map((a) => (
                      <AppRow key={a.id} app={a} active={a.id === current.id} onSelect={() => (innerWidth < 768 ? navigate(`/apps/${a.id}`) : setSelected(a.id))} />
                    ))}
                  </div>
                ) : null,
              )}
            </nav>
          </aside>
          <main className="hidden min-w-0 flex-1 overflow-y-auto md:block">
            <AppHome key={current.id} app={current} card={cards[current.id]} me={account.id} />
          </main>
        </div>
      )}
    </Workspace>
  );
}

function note(app: App) {
  const n = app.liveNote;
  return n && localStorage.getItem("euclid.whatsNew") !== "off" && Date.now() - Date.parse(n.since) < 30 * 864e5 ? n : null;
}

function AppRow({ app, active, onSelect }: { app: App; active: boolean; onSelect: () => void }) {
  const n = note(app);
  return (
    <button
      onClick={onSelect}
      onDoubleClick={() => navigate(`/apps/${app.id}`)}
      className={`flex w-full items-center gap-3.5 rounded-2xl p-2.5 text-left transition ${active ? "bg-surface ring-1 ring-line" : "hover:bg-surface/60"}`}
    >
      <AppIcon app={app} size={52} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-bold">{app.name}</span>
        {n ? <span className="block truncate text-[12.5px] font-medium text-brand">New: {n.message}</span> : !app.liveDeploymentId && <span className="block text-[12.5px] text-muted">Not live yet</span>}
      </span>
    </button>
  );
}

/** One app's home: who it is, Open, its card big, what's new, requests, and what it connects to. */
function AppHome({ app, card, me }: { app: App; card?: Card; me: string }) {
  const n = note(app);
  const admin = isAdmin(app.role);
  const { width, height } = CARD_SIZES.wide;
  return (
    <div className="mx-auto max-w-[900px] px-10 py-10">
      <header className="flex items-center gap-6">
        <AppIcon app={app} size={112} shadow />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[44px] leading-none font-extrabold tracking-[-0.035em]">{app.name}</h1>
          <p className="mt-2 text-[15px] text-muted">{app.role === "owner" ? "Made by you" : app.role === "admin" ? "Shared with you, and you help make it" : "Shared with you"}</p>
        </div>
        <button
          disabled={!app.liveDeploymentId}
          onClick={() => navigate(`/apps/${app.id}`)}
          className="flex h-12 items-center gap-2 rounded-2xl bg-brand px-6 text-[16px] font-bold text-white shadow-[0_10px_24px_-12px_var(--brand)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40"
        >
          Open <ArrowUpRight className="size-5" />
        </button>
      </header>

      <section className="mt-10 grid grid-cols-[auto_1fr] items-start gap-10">
        <div style={{ width: width * BIG, height: height * BIG }}>
          <div style={{ zoom: BIG }}>
            {card ? (
              <CardFrame html={card.html} data={card.data} size="wide" me={me} icon={<AppIcon app={app} size={CARD_NOTCH.wide - 7} />} />
            ) : (
              <Poster app={app} />
            )}
          </div>
        </div>
        <div className="min-w-0 space-y-8 pt-1">
          {n && (
            <div>
              <h2 className="text-[13px] font-semibold text-muted">What's new</h2>
              <p className="mt-1.5 text-[17px] leading-snug font-semibold">{n.message}</p>
              <p className="mt-1 text-[13px] text-muted">{new Date(n.since).toLocaleDateString(undefined, { month: "long", day: "numeric" })}</p>
            </div>
          )}
          <div>
            <h2 className="text-[13px] font-semibold text-muted">What it connects to</h2>
            <div className="mt-2">
              <CapabilityList capabilities={app.capabilities} />
            </div>
          </div>
          {admin && (
            <div className="flex gap-4 text-[14px] font-semibold">
              <Link to={`/apps/${app.id}/manage`} className="hover:text-brand">App page</Link>
              <Link to={`/apps/${app.id}/code`} className="hover:text-brand">Edit code</Link>
            </div>
          )}
        </div>
      </section>

      <Requests app={app} />
    </div>
  );
}

/** Requests for this app: what people asked for, and a box to ask for something. */
function Requests({ app }: { app: App }) {
  const { reload } = useWorkspace();
  const [list, setList] = useState<AppRequest[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api.appRequests(app.id).then((r) => setList(r.requests.filter((x) => x.status !== "dismissed")), () => setList([]));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.id]);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api.createRequest(app.id, text);
      setText("");
      await load();
      reload();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-12 border-t border-line pt-8">
      <h2 className="text-[22px] font-extrabold tracking-tight">Requests</h2>
      <p className="mt-1 text-sm text-muted">Ask {app.role === "owner" ? "yourself, or Claude," : "the people who make it"} for a change. Everyone in {app.name} sees these.</p>
      <div className="mt-4 flex gap-2">
        <input
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder={`What should ${app.name} do differently?`}
          className="h-11 min-w-0 flex-1 rounded-xl bg-tile px-4 text-[15px] outline-none ring-1 ring-line focus:ring-2 focus:ring-brand"
        />
        <button onClick={send} disabled={!text.trim() || busy} className="h-11 rounded-xl bg-ink px-5 text-[14px] font-semibold text-surface disabled:opacity-30">
          {busy ? "Sending…" : "Ask"}
        </button>
      </div>
      <ul className="mt-4">
        {list?.map((r) => (
          <li key={r.id} className="flex items-baseline gap-3 border-b border-line py-3 last:border-0">
            <span className={`shrink-0 text-[12px] font-bold ${r.status === "done" ? "text-emerald-600" : "text-muted"}`}>{r.status === "done" ? "Done" : "Open"}</span>
            <span className="min-w-0 flex-1 text-[15px]">{r.text}</span>
            <span className="shrink-0 text-[12.5px] text-muted">{r.author.isYou ? "you" : r.author.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For apps without a card: the icon's mark, big, on a wash of its own colors, in the card's notched shape. */
function Poster({ app }: { app: App }) {
  const { width, height } = CARD_SIZES.wide;
  const n = CARD_NOTCH.wide;
  const design = designOf(app);
  const base = design.fill.kind === "gradient" ? design.fill.to : design.fill.color;
  const r = 28;
  const q = 11;
  const path = `M${r} 0 H${width - r} A${r} ${r} 0 0 1 ${width} ${r} V${height - n - q} A${q} ${q} 0 0 1 ${width - q} ${height - n} H${width - n + q} A${q} ${q} 0 0 0 ${width - n} ${height - n + q} V${height - q} A${q} ${q} 0 0 1 ${width - n - q} ${height} H${r} A${r} ${r} 0 0 1 0 ${height - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`;
  return (
    <div className="relative" style={{ width, height }}>
      <div className="grid place-items-center bg-tile" style={{ width, height, clipPath: `path('${path}')`, backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${base} 26%, transparent), color-mix(in srgb, ${base} 7%, transparent))` }}>
        <DesignIcon design={{ ...design, markColor: base, layout: "center", size: 0.62 }} size={height * 0.5} markOnly />
      </div>
      <div className="absolute right-0 bottom-0">
        <AppIcon app={app} size={n - 7} />
      </div>
    </div>
  );
}
