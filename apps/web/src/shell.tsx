// The website's frame (the Workspace): a slim left nav (search with ⌘K, Home, Apps, Requests, recent apps, New app,
// Account) beside the page. Kin to the iPhone hub (the brand color, Onest, the Euclid tile) but laid out as a site.
// The apps, their cards, drafts, errors, people and requests load once here and are shared by the pages.
import { localDate } from "@euclid/shell-kit/card";
import { House, LayoutGrid, MessageCircle, Plus, Search } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, isAdmin, type Account, type App, type AppRequest, type Deployment, type Member, type RecordedError } from "./api";
import { CommandPalette } from "./palette";
import { AppIcon, tilePath } from "./icon";
import { Link, usePath } from "./router";
import { lastOpened } from "./versions";

export type LoadedCard = { html: string; data: unknown };

export type WorkspaceData = {
  account: Account;
  apps: { owned: App[]; shared: App[] } | null;
  error: string | null;
  /** Recorded errors per app you manage (ADR: app errors), loaded after the apps. */
  errors: Record<string, RecordedError[]>;
  /** Each managed app's versions, newest first. */
  versions: Record<string, Deployment[]>;
  /** Open requests across your apps (anyone in an app can ask for a change). */
  requests: AppRequest[];
  /** The people in each app you manage (for Activity and People on Home). */
  members: Record<string, Member[]>;
  /** Each app's library card (ADR-029), by app id, once loaded. */
  cards: Record<string, LoadedCard>;
  /** Opens the "make a new app" guide (from the nav or ⌘K). */
  newApp: () => void;
  reload: () => void;
};

const Ctx = createContext<WorkspaceData | null>(null);
export const useWorkspace = () => useContext(Ctx)!;

export function WorkspaceProvider({ account, children }: { account: Account; children: ReactNode }) {
  const [apps, setApps] = useState<WorkspaceData["apps"]>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<WorkspaceData["errors"]>({});
  const [versions, setVersions] = useState<WorkspaceData["versions"]>({});
  const [requests, setRequests] = useState<AppRequest[]>([]);
  const [members, setMembers] = useState<WorkspaceData["members"]>({});
  const [cards, setCards] = useState<WorkspaceData["cards"]>({});
  const [building, setBuilding] = useState(false);

  const reload = useCallback(() => {
    api.apps().then(
      (a) => {
        setApps(a);
        const managed = a.owned.concat(a.shared).filter((x) => isAdmin(x.role));
        Promise.all(managed.map((x) => api.errors(x.id).then((r) => [x.id, r.errors] as const, () => [x.id, []] as const))).then((r) => setErrors(Object.fromEntries(r)));
        Promise.all(managed.map((x) => api.deployments(x.id).then((r) => [x.id, r] as const, () => [x.id, []] as const))).then((r) => setVersions(Object.fromEntries(r)));
        Promise.all(managed.map((x) => api.members(x.id).then((r) => [x.id, r.members] as const, () => [x.id, []] as const))).then((r) => setMembers(Object.fromEntries(r)));
        api.requests().then((r) => setRequests(r.requests), () => {});
        api.cards(localDate()).then(
          async ({ cards: list }) => {
            const loaded = await Promise.all(list.map((c) => api.cardHtml(c.deploymentId).then((html) => [c.appId, { html, data: c.data }] as const, () => null)));
            setCards(Object.fromEntries(loaded.filter((x): x is readonly [string, LoadedCard] => !!x)));
          },
          () => {},
        );
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(reload, [reload]);

  return (
    <Ctx.Provider value={{ account, apps, error, errors, versions, requests, members, cards, reload, newApp: () => setBuilding(true) }}>
      {children}
      <CommandPalette />
      {building && <NewAppDialog onClose={() => setBuilding(false)} />}
    </Ctx.Provider>
  );
}

/** Drafts waiting for you: new versions of apps you manage that you haven't tried or made live. */
export function useDrafts() {
  const { apps } = useWorkspace();
  return (apps ? apps.owned.concat(apps.shared) : []).filter((a) => isAdmin(a.role) && a.pendingDeployment);
}

/** Every app you're in, most recently opened first (then by name). */
export function useAllApps() {
  const { apps } = useWorkspace();
  return useMemo(() => {
    const opened = lastOpened();
    return (apps ? apps.owned.concat(apps.shared) : []).sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || a.name.localeCompare(b.name));
  }, [apps]);
}

/** Apps you've opened in this browser, most recent first. */
export function useRecentApps(n: number) {
  const all = useAllApps();
  const opened = lastOpened();
  return all.filter((a) => opened[a.id]).slice(0, n);
}

/** Open requests someone else made in apps you help make: the ones waiting on you. */
export function useRequestsForYou() {
  const { requests, apps } = useWorkspace();
  const managed = new Set((apps ? apps.owned.concat(apps.shared) : []).filter((a) => isAdmin(a.role)).map((a) => a.id));
  return requests.filter((r) => managed.has(r.appId) && !r.author.isYou);
}

/** Errors recorded in the last 30 days, across apps you manage. */
export function useProblemCount() {
  const { errors } = useWorkspace();
  return Object.values(errors).reduce((n, list) => n + list.length, 0);
}

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="Euclid home">
      <MarkTile size={size} />
      <span className="text-[16px] font-extrabold tracking-[-0.02em]">Euclid</span>
    </Link>
  );
}

function MarkTile({ size: s }: { size: number }) {
  return (
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden>
        <path d={tilePath(s)} fill="var(--brand)" />
        <g stroke="rgba(255,255,255,0.22)" strokeWidth={1}>
          <line x1={0} y1={s / 4} x2={s} y2={s / 4} />
          <line x1={0} y1={(s * 3) / 4} x2={s} y2={(s * 3) / 4} />
          <line x1={s / 4} y1={0} x2={s / 4} y2={s} />
          <line x1={(s * 3) / 4} y1={0} x2={(s * 3) / 4} y2={s} />
        </g>
        <text x={s / 2} y={s * 0.68} textAnchor="middle" fill="#fff" style={{ font: `800 ${s * 0.5}px Onest, sans-serif` }}>
          E
        </text>
      </svg>
  );
}

/** The site's frame: a slim nav on the page's own background (search, Home, Apps, Requests, your recent apps, New app,
 * you), then the page on a soft panel. On phones the nav folds into a bar at the top. */
export function Workspace({ children }: { children: ReactNode }) {
  const path = usePath();
  const { account, newApp } = useWorkspace();
  const needYou = useRequestsForYou().length;
  const recent = useRecentApps(4);
  const initial = (account.displayName ?? account.email).trim().charAt(0).toUpperCase();
  const palette = () => dispatchEvent(new CustomEvent("euclid:palette"));
  const places = [
    { to: "/", label: "Home", icon: House, on: path === "/" },
    { to: "/apps", label: "Apps", icon: LayoutGrid, on: path === "/apps" },
    { to: "/requests", label: "Requests", icon: MessageCircle, on: path === "/requests", count: needYou },
  ];

  return (
    <div className="flex h-full flex-col bg-surface md:flex-row">
      <aside className="hidden w-[232px] shrink-0 flex-col gap-0.5 px-3 py-[18px] md:flex">
        <div className="px-2.5 pb-4">
          <Mark size={24} />
        </div>
        <button onClick={palette} className="mb-2.5 flex h-[34px] items-center gap-2 rounded-[9px] bg-ink/[0.05] px-2.5 text-[13.5px] text-muted transition hover:text-ink">
          <Search className="size-[15px]" />
          Search
          <kbd className="ml-auto font-sans text-[11px] font-semibold">⌘K</kbd>
        </button>
        {places.map((p) => (
          <Link
            key={p.to}
            to={p.to}
            className={`flex h-[34px] items-center gap-2.5 rounded-[9px] px-2.5 text-[14px] transition ${p.on ? "bg-tile font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "font-medium text-ink/80 hover:bg-ink/[0.04]"}`}
          >
            <p.icon className={`size-4 ${p.on ? "" : "text-muted"}`} />
            {p.label}
            {!!p.count && <span className="ml-auto text-[12px] font-semibold text-muted">{p.count}</span>}
          </Link>
        ))}
        {recent.length > 0 && (
          <>
            <p className="px-2.5 pt-5 pb-1.5 text-[12px] font-semibold text-muted">Recent</p>
            {recent.map((a) => (
              <Link key={a.id} to={`/apps/${a.id}`} className="flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] font-medium transition hover:bg-ink/[0.04]">
                <AppIcon app={a} size={20} />
                <span className="truncate">{a.name}</span>
              </Link>
            ))}
          </>
        )}
        <span className="flex-1" />
        <button onClick={newApp} className="mx-1 mb-3 flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-brand text-[13.5px] font-semibold text-white transition hover:brightness-110">
          <Plus className="size-[15px]" />
          New app
        </button>
        <Link to="/account" className={`flex items-center gap-2.5 rounded-[10px] px-2 py-1.5 transition hover:bg-ink/[0.04] ${path === "/account" ? "bg-tile" : ""}`}>
          <span className="grid size-[30px] place-items-center rounded-full bg-ink text-[12px] font-bold text-surface">{initial}</span>
          <span className="truncate text-[13px] font-semibold">{account.displayName ?? account.email}</span>
        </Link>
      </aside>

      <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line bg-menu px-3 md:hidden">
        <Link to="/" aria-label="Euclid home" className="mr-1">
          <MarkTile size={26} />
        </Link>
        {places.map((p) => (
          <Link key={p.to} to={p.to} className={`flex h-8 items-center gap-1 rounded-[9px] px-2.5 text-[13.5px] ${p.on ? "bg-surface font-bold" : "font-medium text-muted"}`}>
            {p.label}
            {!!p.count && <span className="text-[11px] font-bold text-brand">{p.count}</span>}
          </Link>
        ))}
        <span className="flex-1" />
        <button aria-label="Search" onClick={palette} className="grid size-9 place-items-center rounded-[10px] text-muted">
          <Search className="size-[18px]" />
        </button>
        <Link to="/account" aria-label="Account" className="grid size-8 place-items-center rounded-full bg-ink text-[12px] font-bold text-surface">
          {initial}
        </Link>
      </header>

      <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-canvas md:my-2.5 md:mr-2.5 md:rounded-[22px] md:ring-1 md:ring-line">
        {children}
      </main>
    </div>
  );
}

/** How to make a new app: Euclid apps are built by Claude (as a connector) or from the template on a computer. */
export function NewAppDialog({ onClose }: { onClose: () => void }) {
  const mcp = `${location.origin}/mcp`;
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => {
    setCopied(text);
    setTimeout(() => setCopied(null), 1400);
  });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [onClose]);
  const Row = ({ title, text, value }: { title: string; text: string; value: string }) => (
    <div className="space-y-2 border-t border-line pt-4 first:border-0 first:pt-0">
      <p className="font-bold">{title}</p>
      <p className="text-sm text-muted">{text}</p>
      <button onClick={() => copy(value)} className="block w-full rounded-xl bg-surface px-3 py-2.5 text-left font-mono text-[13px] break-all transition hover:ring-1 hover:ring-line">
        {copied === value ? "Copied" : value}
      </button>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md space-y-4 rounded-3xl bg-menu p-6 shadow-2xl ring-1 ring-line" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-extrabold tracking-tight">Make a new app</h2>
        <Row title="With Claude" text="Add Euclid as a connector in Claude, then describe the app. Claude builds it, puts it live and can share it." value={mcp} />
        <Row title="On your computer" text="Start from the template, then edit with Claude Code, the desktop app or any editor." value={`euclid create "My App"`} />
        <button onClick={onClose} className="w-full rounded-xl py-2 text-sm font-semibold text-muted hover:text-ink">
          Close
        </button>
      </div>
    </div>
  );
}
