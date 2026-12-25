// The website's frame (the Workspace): a sidebar with the places the web has (Library, Drafts, Problems, Account) and
// the content beside it. Kin to the iPhone hub (the brand color, Onest, the Euclid tile) but laid out as a site.
// The apps, their drafts and their recorded errors load once here and are shared by the pages.
import { Bug, FlaskConical, LayoutGrid, Plus } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, isAdmin, type Account, type App, type Deployment, type RecordedError } from "./api";
import { tilePath } from "./icon";
import { Link, usePath } from "./router";

export type WorkspaceData = {
  account: Account;
  apps: { owned: App[]; shared: App[] } | null;
  error: string | null;
  /** Recorded errors per app you manage (ADR: app errors), loaded after the apps. */
  errors: Record<string, RecordedError[]>;
  /** Each managed app's versions, newest first, for the activity feed. */
  versions: Record<string, Deployment[]>;
  reload: () => void;
};

const Ctx = createContext<WorkspaceData | null>(null);
export const useWorkspace = () => useContext(Ctx)!;

export function WorkspaceProvider({ account, children }: { account: Account; children: ReactNode }) {
  const [apps, setApps] = useState<WorkspaceData["apps"]>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<WorkspaceData["errors"]>({});
  const [versions, setVersions] = useState<WorkspaceData["versions"]>({});

  const reload = useCallback(() => {
    api.apps().then(
      (a) => {
        setApps(a);
        const managed = a.owned.concat(a.shared).filter((x) => isAdmin(x.role));
        Promise.all(managed.map((x) => api.errors(x.id).then((r) => [x.id, r.errors] as const, () => [x.id, []] as const))).then((r) => setErrors(Object.fromEntries(r)));
        Promise.all(managed.map((x) => api.deployments(x.id).then((r) => [x.id, r] as const, () => [x.id, []] as const))).then((r) => setVersions(Object.fromEntries(r)));
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(reload, [reload]);

  return <Ctx.Provider value={{ account, apps, error, errors, versions, reload }}>{children}</Ctx.Provider>;
}

/** Drafts waiting for you: new versions of apps you manage that you haven't tried or made live. */
export function useDrafts() {
  const { apps } = useWorkspace();
  return (apps ? apps.owned.concat(apps.shared) : []).filter((a) => isAdmin(a.role) && a.pendingDeployment);
}

/** Errors recorded in the last 30 days, across apps you manage. */
export function useProblemCount() {
  const { errors } = useWorkspace();
  return Object.values(errors).reduce((n, list) => n + list.length, 0);
}

export function Mark({ size = 28 }: { size?: number }) {
  const s = size;
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label="Euclid home">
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
      <span className="text-[18px] font-extrabold tracking-[-0.02em]">Euclid</span>
    </Link>
  );
}

/** The site's frame: sidebar on wide screens, a top bar on narrow ones. */
export function Workspace({ children }: { children: ReactNode }) {
  const path = usePath();
  const { account } = useWorkspace();
  const drafts = useDrafts().length;
  const problems = useProblemCount();
  const nav = [
    { to: "/", label: "Library", icon: LayoutGrid, active: path === "/" },
    { to: "/drafts", label: "Drafts", icon: FlaskConical, active: path === "/drafts", badge: drafts ? <span className="ml-auto rounded-md bg-brand px-1.5 py-0.5 text-[11px] font-bold text-white">{drafts}</span> : null },
    { to: "/problems", label: "Problems", icon: Bug, active: path === "/problems", badge: problems ? <span className="ml-auto text-[12px] font-bold text-red-600">{problems}</span> : null },
  ];
  const initial = (account.displayName ?? account.email).trim().charAt(0).toUpperCase();

  return (
    <div className="flex min-h-full">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-6 border-r border-line bg-menu px-4 py-5 lg:flex">
        <Mark />
        <nav className="flex flex-col gap-0.5">
          {nav.map(({ to, label, icon: Icon, active, badge }) => (
            <Link
              key={to}
              to={to}
              className={`flex h-10 items-center gap-3 rounded-xl px-3 text-[14.5px] transition ${active ? "bg-brand/10 font-bold text-brand" : "font-medium text-ink hover:bg-surface"}`}
            >
              <Icon className={`size-[17px] ${active ? "text-brand" : "text-muted"}`} />
              {label}
              {badge}
            </Link>
          ))}
        </nav>
        <div className="mt-auto space-y-4">
          <NewAppCard />
          <Link to="/account" className={`flex items-center gap-2.5 rounded-xl p-1.5 transition hover:bg-surface ${path === "/account" ? "bg-surface" : ""}`}>
            <span className="grid size-8 place-items-center rounded-full bg-brand text-[13px] font-bold text-white">{initial}</span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[13px] font-semibold">{account.displayName ?? "Account"}</span>
              <span className="block truncate text-xs text-muted">{account.email}</span>
            </span>
          </Link>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex h-14 items-center gap-4 border-b border-line bg-menu px-4 lg:hidden">
          <Mark size={24} />
          <nav className="flex flex-1 justify-end gap-1">
            {nav.map(({ to, label, icon: Icon, active }) => (
              <Link key={to} to={to} aria-label={label} className={`grid size-9 place-items-center rounded-xl ${active ? "bg-brand/10 text-brand" : "text-muted"}`}>
                <Icon className="size-[18px]" />
              </Link>
            ))}
            <Link to="/account" aria-label="Account" className="ml-1 grid size-9 place-items-center rounded-full bg-brand text-[13px] font-bold text-white">
              {initial}
            </Link>
          </nav>
        </header>
        {children}
      </div>
    </div>
  );
}

function NewAppCard() {
  return (
    <div className="rounded-2xl bg-tile p-3.5 ring-1 ring-line">
      <p className="text-[13px] font-bold">New app</p>
      <p className="mt-1 mb-3 text-[12.5px] leading-snug text-muted">Ask Claude to build one, or start from the template on your computer.</p>
      <a href="/#build" className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-brand px-3 text-[13px] font-semibold text-white shadow-[0_3px_10px_-4px_var(--brand)] transition hover:brightness-110">
        <Plus className="size-3.5" strokeWidth={2.6} /> How to start
      </a>
    </div>
  );
}
