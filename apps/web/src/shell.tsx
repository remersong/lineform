// The website's frame (the Workspace): a slim top bar (the Library for using apps, the Studio for making them, search
// with ⌘K, Account) over the page. Kin to the iPhone hub (the brand color, Onest, the Euclid tile) but laid out as a site.
// The apps, their drafts and their recorded errors load once here and are shared by the pages.
import { Search } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, isAdmin, type Account, type App, type AppRequest, type Deployment, type RecordedError } from "./api";
import { CommandPalette } from "./palette";
import { tilePath } from "./icon";
import { Link, usePath } from "./router";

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
  /** Opens the "make a new app" guide (from the Studio or ⌘K). */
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
  const [building, setBuilding] = useState(false);

  const reload = useCallback(() => {
    api.apps().then(
      (a) => {
        setApps(a);
        const managed = a.owned.concat(a.shared).filter((x) => isAdmin(x.role));
        Promise.all(managed.map((x) => api.errors(x.id).then((r) => [x.id, r.errors] as const, () => [x.id, []] as const))).then((r) => setErrors(Object.fromEntries(r)));
        Promise.all(managed.map((x) => api.deployments(x.id).then((r) => [x.id, r] as const, () => [x.id, []] as const))).then((r) => setVersions(Object.fromEntries(r)));
        api.requests().then((r) => setRequests(r.requests), () => {});
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(reload, [reload]);

  return (
    <Ctx.Provider value={{ account, apps, error, errors, versions, requests, reload, newApp: () => setBuilding(true) }}>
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

/** The site's frame: a slim bar (the Library for using apps, the Studio for making them, search, you), then the page. */
export function Workspace({ children, bleed = false }: { children: ReactNode; bleed?: boolean }) {
  const path = usePath();
  const { account, requests } = useWorkspace();
  const waiting = useDrafts().length + useProblemCount() + requests.filter((r) => !r.author.isYou).length;
  const studio = path.startsWith("/studio") || path === "/drafts" || path === "/problems";
  const tab = (to: string, label: string, active: boolean, count = 0) => (
    <Link to={to} className={`flex h-8 items-center gap-1.5 rounded-[9px] px-3.5 text-[13.5px] transition ${active ? "bg-tile font-bold shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "font-medium text-muted hover:text-ink"}`}>
      {label}
      {count > 0 && <span className="rounded-md bg-brand px-1.5 text-[11px] leading-[18px] font-bold text-white">{count}</span>}
    </Link>
  );
  const initial = (account.displayName ?? account.email).trim().charAt(0).toUpperCase();

  return (
    <div className={`flex flex-col ${bleed ? "h-full" : "min-h-full"}`}>
      <header className="relative z-30 flex h-[60px] shrink-0 items-center gap-3 border-b border-line bg-menu px-4 sm:gap-6 sm:px-7">
        <Mark size={24} />
        <nav className="flex gap-0.5 rounded-xl bg-surface p-1">
          {tab("/", "Library", path === "/")}
          {tab("/studio", "Studio", studio, waiting)}
        </nav>
        <span className="flex-1" />
        <button
          onClick={() => dispatchEvent(new CustomEvent("euclid:palette"))}
          className="hidden h-9 w-72 items-center gap-2 rounded-[10px] bg-surface px-3 text-[13.5px] text-muted transition hover:text-ink md:flex"
        >
          <Search className="size-4" />
          Search apps and pages
          <kbd className="ml-auto rounded-md bg-tile px-1.5 py-0.5 font-sans text-[11px] font-semibold ring-1 ring-line">⌘K</kbd>
        </button>
        <button aria-label="Search" onClick={() => dispatchEvent(new CustomEvent("euclid:palette"))} className="grid size-9 place-items-center rounded-[10px] text-muted md:hidden">
          <Search className="size-[18px]" />
        </button>
        <Link to="/account" aria-label="Account" className="grid size-9 place-items-center rounded-full bg-ink text-[13px] font-bold text-surface transition hover:scale-105">
          {initial}
        </Link>
      </header>
      <div className={bleed ? "relative min-h-0 flex-1" : "flex-1"}>{children}</div>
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
