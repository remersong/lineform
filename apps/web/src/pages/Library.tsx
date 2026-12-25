import { CARD_NOTCH, CARD_SIZES, type CardSize } from "@euclid/contracts";
import { CardFrame } from "@euclid/shell-kit/card";
import { localDate } from "@euclid/shell-kit/card";
import { useEffect, useState } from "react";
import { api, isAdmin, type Account, type App } from "../api";
import { Notice, Spinner } from "../components";
import { AppIcon, designOf, DesignIcon } from "../icon";
import { Link, navigate } from "../router";
import { lastOpened, pendingVersion } from "../versions";

// The library, like the iPhone hub's: a brand-colored header, and your apps as cards on a sheet that rises over it.
// Each card is the app's own picture (ADR-029) with its icon in the notch at the corner; clicking the card opens the
// app, clicking the icon opens its settings (for apps you manage).

type Card = { html: string; data: unknown };

export function Library({ account }: { account: Account }) {
  const [apps, setApps] = useState<{ owned: App[]; shared: App[] } | null>(null);
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.apps().then(setApps, (e: Error) => setError(e.message));
    // Cards are a bonus: without them the library shows each app's mark instead.
    api.cards(localDate()).then(
      async ({ cards: list }) => {
        const loaded = await Promise.all(
          list.map(async (c) => [c.appId, { html: await api.cardHtml(c.deploymentId), data: c.data }] as const).map((p) => p.catch(() => null)),
        );
        setCards(Object.fromEntries(loaded.filter((x): x is readonly [string, Card] => !!x)));
      },
      () => {},
    );
  }, []);

  const opened = lastOpened();
  const recent = (list: App[]) =>
    [...list].sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || Number(!!cards[b.id]) - Number(!!cards[a.id]) || a.name.localeCompare(b.name));
  const owned = apps ? recent(apps.owned) : [];
  const hero = owned[0];
  const initial = (account.displayName ?? account.email).trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-full bg-brand">
      <header className="mx-auto flex max-w-5xl items-center px-5 pt-7 pb-14 sm:px-8">
        <h1 className="flex-1 text-[30px] font-extrabold tracking-[-0.03em] text-white">Library</h1>
        <Link
          to="/account"
          aria-label="Account"
          className="grid size-9 place-items-center rounded-full bg-white text-[15px] font-bold text-brand transition hover:scale-105"
        >
          {initial}
        </Link>
      </header>
      <main className="-mt-7 min-h-[calc(100vh-72px)] rounded-t-[32px] bg-surface">
        <div className="mx-auto max-w-5xl space-y-10 px-5 pt-7 pb-20 sm:px-8">
          {error && <Notice tone="error">{error}</Notice>}
          {!apps && !error && <Spinner />}
          {apps && (
            <>
              <section className="space-y-5">
                <h2 className="text-[13px] font-semibold text-muted">Your apps</h2>
                {owned.length === 0 ? (
                  <EmptyLibrary />
                ) : (
                  <>
                    {hero && <Tile app={hero} size="wide" card={cards[hero.id]} me={account.id} />}
                    <ul className="flex flex-wrap gap-x-4 gap-y-7 sm:gap-x-5">
                      {owned.slice(1).map((app) => (
                        <li key={app.id}>
                          <Tile app={app} size="small" card={cards[app.id]} me={account.id} />
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
              {apps.shared.length > 0 && (
                <section className="space-y-5">
                  <h2 className="text-[13px] font-semibold text-muted">Shared with you</h2>
                  <ul className="flex flex-wrap gap-x-4 gap-y-7 sm:gap-x-5">
                    {recent(apps.shared).map((app) => (
                      <li key={app.id}>
                        <Tile app={app} size="small" card={cards[app.id]} me={account.id} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/** One app: its card (or its mark on a wash of its color), its icon in the corner notch, its name under it. */
function Tile({ app, size, card, me }: { app: App; size: CardSize; card?: Card; me: string }) {
  const { width, height } = CARD_SIZES[size];
  const notch = CARD_NOTCH[size];
  const radius = size === "wide" ? 28 : 24;
  const admin = isAdmin(app.role);
  const pending = admin ? pendingVersion(app) : null;
  const meta = pending ? "New version" : !app.liveDeploymentId ? "Not live yet" : app.role === "owner" ? null : "Shared";
  const icon = (
    <button
      type="button"
      aria-label={admin ? `${app.name} settings` : app.name}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        navigate(admin ? `/apps/${app.id}/manage` : `/apps/${app.id}`);
      }}
      className="block transition hover:scale-105 active:scale-95"
    >
      <AppIcon app={app} size={notch - 7} />
    </button>
  );

  return (
    <div style={{ width }} className={app.liveDeploymentId ? "" : "opacity-60"}>
      <div className="group relative transition duration-200 hover:-translate-y-0.5">
        <Link to={`/apps/${app.id}`} aria-label={app.name} className="block rounded-[28px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
          {card ? (
            <CardFrame html={card.html} data={card.data} size={size} me={me} icon={<span style={{ display: "block", width: notch - 7, height: notch - 7 }} />} />
          ) : (
            <Poster app={app} width={width} height={height} radius={radius} notch={notch} />
          )}
        </Link>
        <div className="absolute right-0 bottom-0">{icon}</div>
      </div>
      <div className="mt-2.5 flex items-baseline gap-2 px-0.5">
        <span className={`truncate font-bold ${size === "wide" ? "text-lg" : "text-[15px]"}`}>{app.name}</span>
        {meta && <span className={`shrink-0 text-xs ${pending ? "font-semibold text-brand" : "text-muted"}`}>{meta}</span>}
      </div>
    </div>
  );
}

/** For apps without a card: the icon's mark, big, on a wash of its own colors, in the card's notched shape. */
function Poster({ app, width, height, radius, notch }: { app: App; width: number; height: number; radius: number; notch: number }) {
  const design = designOf(app);
  const base = design.fill.kind === "gradient" ? design.fill.to : design.fill.color;
  return (
    <div
      className="grid place-items-center bg-tile"
      style={{
        width,
        height,
        clipPath: `path('${notchedCard(width, height, radius, notch)}')`,
        backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${base} 28%, transparent), color-mix(in srgb, ${base} 8%, transparent))`,
      }}
    >
      <div style={{ opacity: 0.9 }}>
        <DesignIcon design={{ ...design, markColor: base, layout: "center", size: 0.62 }} size={height * 0.5} markOnly />
      </div>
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

function EmptyLibrary() {
  return (
    <Notice>
      <p className="font-semibold">No apps yet.</p>
      <p className="mt-1 text-muted">
        Create one from a terminal with <code className="rounded-md bg-surface px-1.5 py-0.5 text-ink">euclid create "My App"</code>, or ask Claude to build one.
      </p>
    </Notice>
  );
}
