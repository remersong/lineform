import { hostBridge } from "@lineform/shell-kit";
import { Flag, LogOut, MoreHorizontal, RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type GuestLaunch, type GuestOpen } from "../api";
import { NAME } from "../brand";
import { buttonClass, Notice, Spinner, subtleButtonClass } from "../components";
import { AppIcon } from "../icon";
import { ReportAppSheet } from "../people-sheet";

const START_TIMEOUT_MS = 10_000;

/** What this browser was given to come back with, for each link. Without storage (some private windows), it lasts until the page closes. */
const store = (token: string) => {
  const at = `lineform.guest.${token}`;
  let held: string | undefined;
  return {
    get: () => {
      try {
        return localStorage.getItem(at) ?? held;
      } catch {
        return held;
      }
    },
    set: (key: string | null) => {
      held = key ?? undefined;
      try {
        if (key) localStorage.setItem(at, key);
        else localStorage.removeItem(at);
      } catch {}
    },
  };
};

/** /g/<token>: an app opened from a link, without an account (ADR-047). */
export default function Guest({ token }: { token: string }) {
  const keys = useRef(store(token)).current;
  const [open, setOpen] = useState<GuestOpen | null>(null);
  const [failed, setFailed] = useState<{ message: string; gone: boolean } | null>(null);
  // The link's code, while the app asks for something more: both are needed to get in.
  const code = useRef<string | undefined>(undefined);
  const [runs, setRuns] = useState(0);

  const take = useCallback((next: GuestOpen) => {
    if ("key" in next && next.key) keys.set(next.key);
    setOpen(next);
    setRuns((n) => n + 1);
  }, [keys]);
  const start = useCallback(() => {
    setOpen(null);
    setFailed(null);
    api.guestOpen(token, keys.get()).then(take, (e: Error) => setFailed({ message: e.message, gone: e instanceof ApiError && e.status === 404 }));
  }, [token, keys, take]);
  useEffect(start, [start]);
  useEffect(() => {
    document.title = open?.app.name ?? NAME;
  }, [open]);

  if (failed)
    return (
      <Centered>
        <h1 className="text-[22px] font-bold text-balance">{failed.gone ? "This link isn't working" : "Couldn't open this"}</h1>
        <p className="mt-2 text-[15px] text-muted">{failed.gone ? "It may have been turned off. Ask whoever sent it for a new one." : failed.message}</p>
        {!failed.gone && <button className={`${buttonClass} mt-5`} onClick={start}>Try again</button>}
      </Centered>
    );
  if (!open) return <Centered><Spinner label="Opening" /></Centered>;
  if (open.step === "code")
    return <EnterLinkCode open={open} enter={async (typed) => { const next = await api.guestEnter(token, { code: typed }); code.current = typed; take(next); }} />;
  return <Run key={runs} token={token} launch={open} keys={keys} restart={start} enter={async (answers) => take(await api.guestEnter(token, { code: code.current, answers }))} />;
}

const Centered = ({ children }: { children: React.ReactNode }) => (
  <main className="grid min-h-full place-items-center p-6">
    <div className="w-full max-w-[360px]">{children}</div>
  </main>
);

function EnterLinkCode({ open, enter }: { open: GuestOpen; enter: (code: string) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setError("Type the code first");
    setBusy(true);
    setError(null);
    enter(code).catch((err: Error) => (setError(err.message), setBusy(false)));
  };
  return (
    <Centered>
      <form onSubmit={submit}>
        <AppIcon app={open.app} size={56} />
        <h1 className="mt-5 text-[24px] leading-tight font-bold text-balance">Enter the code for {open.app.name}</h1>
        <p className="mt-2 text-[15px] text-muted">Whoever sent you the link has it.</p>
        <input aria-label="Code" autoFocus autoComplete="off" autoCapitalize="characters" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} className="mt-5 w-full rounded-xl border border-line bg-tile px-4 py-3 text-[18px] font-semibold" />
        {error && <p role="alert" className="mt-2 text-[14.5px] font-medium text-red-600 dark:text-red-400">{error}</p>}
        <button className={`${buttonClass} mt-4 w-full justify-center py-3`} disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
      </form>
    </Centered>
  );
}

/** The app itself, or its own way in. */
function Run({ token, launch, keys, restart, enter }: { token: string; launch: GuestLaunch; keys: ReturnType<typeof store>; restart: () => void; enter: (answers: Record<string, string>) => Promise<void> }) {
  const { app } = launch;
  const iframe = useRef<HTMLIFrameElement>(null);
  const [started, setStarted] = useState(false);
  const [late, setLate] = useState(false);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(launch.user.displayName);
  const inside = launch.step === "in";

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);

  const leave = async () => {
    await api.guestLeave(token, keys.get() ?? "").catch(() => {});
    keys.set(null);
  };

  useEffect(() => {
    const stop = hostBridge({
      iframe: iframe.current!,
      apiUrl: location.origin,
      // Before they're in there's no token, and nothing to refresh.
      token: { token: launch.appToken ?? "", expiresAt: launch.appTokenExpiresAt ?? "2999-01-01T00:00:00Z" },
      refreshToken: async () => {
        try {
          const fresh = await api.guestToken(token, keys.get() ?? "");
          return { token: fresh.appToken, expiresAt: fresh.appTokenExpiresAt };
        } catch (e) {
          if (e instanceof ApiError && (e.status === 401 || e.status === 404)) restart();
          throw e;
        }
      },
      user: { id: launch.user.id, displayName: launch.user.displayName, picture: null },
      app: { id: app.id, name: app.name, role: "guest", env: launch.env, deploymentNumber: launch.deployment.number },
      space: launch.space,
      onStarted: () => setStarted(true),
      onAppError: setError,
      onNotice: setNotice,
      guest: {
        state: { in: inside, info: launch.info },
        enter,
        setName: async (n) => {
          const saved = (await api.guestName(token, keys.get() ?? "", n)).name;
          setName(saved);
          return saved;
        },
        leave,
        restart,
      },
    });
    const timer = setTimeout(() => setLate(true), START_TIMEOUT_MS);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);

  const row = "flex h-12 w-full items-center gap-3 border-b border-line px-4 text-left text-[15px] font-medium last:border-0 hover:text-brand";
  return (
    <div className="relative flex h-full flex-col">
      {reporting && <ReportAppSheet app={app} done={() => setReporting(false)} report={(body) => api.guestReport(token, body)} />}
      <header className="relative z-20 flex h-12 shrink-0 items-center gap-2.5 border-b border-line bg-surface px-3">
        <AppIcon app={app} size={28} />
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{app.name}</span>
        {launch.env === "preview" && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[12.5px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100">Test data</span>}
        <button aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="grid size-9 place-items-center rounded-xl text-muted hover:bg-tile hover:text-ink">
          <MoreHorizontal className="size-5" />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
            <div className="absolute top-[46px] right-3 z-20 w-72 overflow-hidden rounded-2xl bg-menu shadow-[0_24px_60px_-20px_rgba(0,0,0,0.4),0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-line">
              <div className="border-b border-line px-4 py-3 text-[13.5px] text-muted">
                {name ? <p className="text-[15px] font-semibold text-ink">{name}</p> : null}
                <p>You're a guest here, without an account.</p>
                {launch.connects.length > 0 && <p className="mt-1">Connects to {launch.connects.map((h) => h.replace(/^\*\./, "")).join(", ")}</p>}
              </div>
              <button className={row} onClick={restart}><RotateCw className="size-4 text-muted" /> Reload</button>
              {inside && <button className={row} onClick={() => void leave().then(restart)}><LogOut className="size-4 text-muted" /> I'm done on this device</button>}
              <button className={row} onClick={() => (setMenu(false), setReporting(true))}><Flag className="size-4 text-muted" /> Report {app.name}</button>
              <a className={row} href="/landing">Made with {NAME}</a>
            </div>
          </>
        )}
      </header>
      <iframe ref={iframe} title={app.name} src={launch.bundle.baseUrl} sandbox="allow-scripts allow-forms" referrerPolicy="origin" className={`w-full flex-1 border-0 bg-white ${late && !started ? "hidden" : ""}`} />
      {late && !started && (
        <div className="mx-auto w-full max-w-md flex-1 space-y-3 p-6">
          <Notice tone="error">{app.name} didn't start. Tell whoever sent you the link if it keeps happening.</Notice>
          <button className={subtleButtonClass} onClick={restart}>Reload</button>
        </div>
      )}
      {notice && <p role="status" className="pointer-events-none fixed bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-ink px-4 py-2.5 text-[14px] font-semibold text-surface shadow-xl">{notice}</p>}
      {error && started && (
        <div role="alert" className="absolute inset-x-3 bottom-3 mx-auto flex max-w-lg items-center gap-3 rounded-2xl bg-slate-900 p-3 text-sm text-white shadow-lg dark:bg-slate-800">
          <span className="flex-1">Something went wrong in {app.name}.</span>
          <button className="rounded-lg px-2.5 py-1 font-medium hover:bg-slate-700" onClick={restart}>Reload</button>
          <button aria-label="Dismiss" className="rounded-lg p-1 hover:bg-slate-700" onClick={() => setError(null)}><X className="size-4" /></button>
        </div>
      )}
    </div>
  );
}
