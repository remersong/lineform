// The website's frame (the Workspace): a slim left nav (search with ⌘K, Home, Apps, Requests, recent apps, New app,
// Account) beside the page. Kin to the iPhone hub (the brand color, Onest) but laid out as a site.
// The apps, their cards, drafts, errors, people and requests load once here and are shared by the pages.
import { NAME } from "./brand";
import { localDate } from "@lineform/shell-kit/card";
import { BookOpen, House, LayoutGrid, MessageCircle, Plus, Search, Users } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, isAdmin, type Account, type App, type AppInvitation, type AppRequest, type Deployment, type Member, type Friends, type RecordedError, type Report, type SentInvitation } from "./api";
import { NewAppDialog } from "./pages/NewApp";
import { CommandPalette } from "./palette";
import { Avatar } from "./components";
import { AppIcon } from "./icon";
import { Link, navigate, usePath } from "./router";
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
  /** Reports waiting on you: from apps you run, and for a moderator all of them. */
  reports: Report[];
  /** Your friends, and what's waiting on you from people. */
  friends: Friends | null;
  /** Apps people invited you to, and the invitations you sent. */
  invitations: { incoming: AppInvitation[]; outgoing: SentInvitation[] };
  setAccount: (a: Account) => void;
  /** The people in each app you manage (for Activity and People on Home). */
  members: Record<string, Member[]>;
  /** Each app's library card (ADR-029), by app id, once loaded. */
  cards: Record<string, LoadedCard>;
  /** Goes to the page about making one (from the nav or ⌘K). */
  newApp: () => void;
  /** Opens the dialog that makes an app from an uploaded folder or zip. */
  uploadApp: () => void;
  reload: () => void;
};

const Ctx = createContext<WorkspaceData | null>(null);
/** Only the docs are ever shown without one (before signing in), and they check. */
export const useWorkspace = () => useContext(Ctx)!;

export function WorkspaceProvider({ account, setAccount, children }: { account: Account; setAccount: (a: Account) => void; children: ReactNode }) {
  const [apps, setApps] = useState<WorkspaceData["apps"]>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<WorkspaceData["errors"]>({});
  const [versions, setVersions] = useState<WorkspaceData["versions"]>({});
  const [requests, setRequests] = useState<AppRequest[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [friends, setFriends] = useState<Friends | null>(null);
  const [invitations, setInvitations] = useState<WorkspaceData["invitations"]>({ incoming: [], outgoing: [] });
  const [members, setMembers] = useState<WorkspaceData["members"]>({});
  const [cards, setCards] = useState<WorkspaceData["cards"]>({});
  const [uploading, setUploading] = useState(false);

  const reload = useCallback(() => {
    api.apps().then(
      (a) => {
        setApps(a);
        const managed = a.owned.concat(a.shared).filter((x) => isAdmin(x.role));
        Promise.all(managed.map((x) => api.errors(x.id).then((r) => [x.id, r.errors] as const, () => [x.id, []] as const))).then((r) => setErrors(Object.fromEntries(r)));
        Promise.all(managed.map((x) => api.deployments(x.id).then((r) => [x.id, r] as const, () => [x.id, []] as const))).then((r) => setVersions(Object.fromEntries(r)));
        Promise.all(managed.map((x) => api.members(x.id).then((r) => [x.id, r.members] as const, () => [x.id, []] as const))).then((r) => setMembers(Object.fromEntries(r)));
        api.requests().then((r) => setRequests(r.requests), () => {});
        api.friends().then(setFriends, () => {});
        api.invitations().then(setInvitations, () => {});
        api.reports().then((r) => setReports(r.reports), () => {});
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
  // An invitation may have come while this was in another tab.
  useEffect(() => {
    const back = () => document.visibilityState === "visible" && void api.invitations().then(setInvitations, () => {});
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  return (
    <Ctx.Provider value={{ account, apps, error, errors, versions, requests, reports, friends, invitations, setAccount, members, cards, reload, newApp: () => navigate("/start"), uploadApp: () => setUploading(true) }}>
      {children}
      <CommandPalette />
      {uploading && <NewAppDialog onClose={() => setUploading(false)} />}
    </Ctx.Provider>
  );
}

/** Drafts waiting for you: new versions of apps you manage that you haven't tried or made live. */
export function useDrafts() {
  const { apps } = useWorkspace();
  return (apps ? apps.owned.concat(apps.shared) : []).filter((a) => isAdmin(a.role) && a.pendingDeployment && !isUntouched(a));
}

/** What an app's first version is called when it's the template as it came (create_app in apps/api/src/mcp.ts). */
export const STARTED_AS = "Template";
/** Made, but never changed: still the template, or nothing saved at all. It stays out of the library until there's something in it. */
export const isUntouched = (a: App) => a.role === "owner" && !a.takenDown && !a.liveDeploymentId && (!a.pendingDeployment || a.pendingDeployment.message === STARTED_AS);

/** Every app you're in, most recently opened first (then by name), without the ones that are still the template. */
export function useAllApps() {
  const { apps } = useWorkspace();
  return useMemo(() => {
    const opened = lastOpened();
    return (apps ? apps.owned.concat(apps.shared) : []).filter((a) => !isUntouched(a)).sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || a.name.localeCompare(b.name));
  }, [apps]);
}

/** Apps you've opened in this browser, most recent first. */
function useRecentApps(n: number) {
  const all = useAllApps();
  const opened = lastOpened();
  return all.filter((a) => opened[a.id]).slice(0, n);
}

/** Open requests someone else made in apps you help make: the ones waiting on you. */
function useRequestsForYou() {
  const { requests, apps } = useWorkspace();
  const managed = new Set((apps ? apps.owned.concat(apps.shared) : []).filter((a) => isAdmin(a.role)).map((a) => a.id));
  return requests.filter((r) => managed.has(r.appId) && !r.author.isYou);
}

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label={`${NAME} home`}>
      <MarkTile size={size} />
      <span className="text-[16px] font-extrabold tracking-[-0.02em]">{NAME}</span>
    </Link>
  );
}

function MarkTile({ size }: { size: number }) {
  return <img src="/logo.svg" width={size} height={size} alt="" />;
}

/** The site's frame: a slim nav on the page's own background (search, Home, Apps, Requests, your recent apps, New app,
 * you), then the page on a soft panel. On phones the nav folds into a bar at the top. */
export function Workspace({ children }: { children: ReactNode }) {
  const path = usePath();
  const { account, newApp, reports, friends, invitations } = useWorkspace();
  const fromPeople = invitations.incoming.length + (friends ? friends.incoming.length + friends.asks.length + friends.friends.filter((f) => f.isNew).length : 0);
  const needYou = useRequestsForYou().length + reports.length;
  const recent = useRecentApps(4);
  const you = { id: account.id, name: account.displayName ?? account.email, picture: account.picture };
  const palette = () => dispatchEvent(new CustomEvent("lineform:palette"));
  const places = [
    { to: "/", label: "Home", icon: House, on: path === "/" },
    { to: "/apps", label: "Apps", icon: LayoutGrid, on: path === "/apps" },
    { to: "/requests", label: "Requests", icon: MessageCircle, on: path === "/requests", count: needYou },
    { to: "/people", label: "People", icon: Users, on: path.startsWith("/people"), count: fromPeople },
    { to: "/docs", label: "Docs", icon: BookOpen, on: path.startsWith("/docs") },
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
          <Avatar person={you} size={30} />
          <span className="truncate text-[13px] font-semibold">{account.displayName ?? account.email}</span>
        </Link>
      </aside>

      <header className="flex h-14 shrink-0 items-center gap-0.5 border-b border-line bg-menu px-3 md:hidden">
        <Link to="/" aria-label={`${NAME} home`} className="mr-1">
          <MarkTile size={26} />
        </Link>
        {places.map((p) => (
          <Link key={p.to} to={p.to} className={`flex h-8 items-center gap-1 rounded-[9px] px-1.5 text-[13.5px] sm:px-2.5 ${p.on ? "bg-surface font-bold" : "font-medium text-muted"}`}>
            {p.label}
            {!!p.count && <span className="text-[11px] font-bold text-brand">{p.count}</span>}
          </Link>
        ))}
        <span className="flex-1" />
        <button aria-label="Search" onClick={palette} className="grid size-9 place-items-center rounded-[10px] text-muted">
          <Search className="size-[18px]" />
        </button>
        <Link to="/account" aria-label="Account" className="grid size-8 place-items-center">
          <Avatar person={you} size={32} />
        </Link>
      </header>

      <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-canvas md:my-2.5 md:mr-2.5 md:rounded-[22px] md:ring-1 md:ring-line">
        {children}
      </main>
    </div>
  );
}
