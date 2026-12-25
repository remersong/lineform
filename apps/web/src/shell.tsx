// The website's frame (the Workspace): a slim top bar with the places the web has (Desk, Drafts, Problems, a New app
// guide, Account) over the page. Kin to the iPhone hub (the brand color, Onest, the Euclid tile) but laid out as a site.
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

/** The site's frame: a slim bar with the places the web has, then the page. */
export function Workspace({ children, bleed = false }: { children: ReactNode; bleed?: boolean }) {
  const path = usePath();
  const { account } = useWorkspace();
  const drafts = useDrafts().length;
  const problems = useProblemCount();
  const [building, setBuilding] = useState(false);
  const nav = [
    { to: "/", label: "Desk", icon: LayoutGrid, active: path === "/", count: 0 },
    { to: "/drafts", label: "Drafts", icon: FlaskConical, active: path === "/drafts", count: drafts },
    { to: "/problems", label: "Problems", icon: Bug, active: path === "/problems", count: problems },
  ];
  const initial = (account.displayName ?? account.email).trim().charAt(0).toUpperCase();

  return (
    <div className={`flex flex-col ${bleed ? "h-full" : "min-h-full"}`}>
      <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-menu px-4 sm:gap-6 sm:px-6">
        <Mark size={24} />
        <nav className="flex gap-1">
          {nav.map(({ to, label, icon: Icon, active, count }) => (
            <Link
              key={to}
              to={to}
              aria-label={label}
              className={`flex h-9 items-center gap-2 rounded-[10px] px-2.5 text-sm transition sm:px-3 ${active ? "bg-surface font-bold" : "font-medium text-muted hover:text-ink"}`}
            >
              <Icon className="size-4 sm:hidden" />
              <span className="hidden sm:inline">{label}</span>
              {count > 0 && (
                <span className={`rounded-md px-1.5 text-[11px] leading-[18px] font-bold text-white ${label === "Problems" ? "bg-red-600" : "bg-brand"}`}>{count}</span>
              )}
            </Link>
          ))}
        </nav>
        <span className="flex-1" />
        <button
          onClick={() => setBuilding(true)}
          className="flex h-9 items-center gap-1.5 rounded-[10px] bg-brand px-3 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.97]"
        >
          <Plus className="size-4" strokeWidth={2.6} />
          <span className="hidden sm:inline">New app</span>
        </button>
        <Link to="/account" aria-label="Account" className="grid size-9 place-items-center rounded-full bg-ink text-[13px] font-bold text-surface transition hover:scale-105">
          {initial}
        </Link>
      </header>
      <div className={bleed ? "relative min-h-0 flex-1" : "flex-1"}>{children}</div>
      {building && <NewAppDialog onClose={() => setBuilding(false)} />}
    </div>
  );
}

/** How to make a new app: Euclid apps are built by Claude (as a connector) or from the template on a computer. */
function NewAppDialog({ onClose }: { onClose: () => void }) {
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
