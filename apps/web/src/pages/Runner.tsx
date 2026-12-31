import { NAME } from "../brand";
import { ChevronLeft, Code2, Flag, Info, RotateCw, LogOut, SlidersHorizontal, Sparkles, TriangleAlert, Users, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, isAdmin, type Account, type App, type Launch, type Permissions } from "../api";
import { hostBridge } from "@lineform/shell-kit";
import { buildDeployment } from "../build/client";
import { AgeLine, Avatar, buttonClass, CapabilityList, Notice, PrivacyLines, Spinner, subtleButtonClass, Switch } from "../components";
import { AppIcon } from "../icon";
import { Link, navigate } from "../router";
import { pendingVersion, previousVersion, recordOpened } from "../versions";
import { Activity } from "./Copies";
import { ReportAppSheet, usePeopleSheet } from "../people-sheet";

const START_TIMEOUT_MS = 10_000;

/** Runs one app full-window in a sandboxed iframe (opaque origin: no access to the shell, cookies or other apps). */
export function Runner({ appId, account, previewDeploymentId }: { appId: string; account: Account; previewDeploymentId?: string }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [app, setApp] = useState<App | null>(null);
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; status?: number; changes?: string[] } | null>(null);
  const failed = (e: Error) => setLoadError({ message: e.message, status: e instanceof ApiError ? e.status : undefined, ...(e instanceof ApiError && e.code === "privacy_changed" && { changes: e.details ?? [] }) });
  const [title, setTitle] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [didntStart, setDidntStart] = useState(false);
  const [appError, setAppError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const preview = !!previewDeploymentId;
  /** "groups" apps: the group to open in (undefined: the one opened last). */
  const [spaceId, setSpaceId] = useState<string | undefined>();
  // A short message from the shell over the app ("Sharing with Sam in Picks", "Copied to the clipboard").
  const [notice, setNotice] = useState<{ text: string; key: number } | null>(null);
  const showNotice = useCallback((text: string) => setNotice({ text, key: Date.now() }), []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);
  const { sheet: peopleSheet, handlers: peopleHandlers, checkIntroductions } = usePeopleSheet(app, launch?.space, showNotice);
  const peopleRef = useRef(peopleHandlers);

  // Anyone the app's server introduced you to since you last looked; while it's open, the app says when to check.
  useEffect(() => {
    if (app && !preview) void checkIntroductions();
  }, [app?.id, preview, checkIntroductions]);

  // Names for "Reads data from", for the apps this person can see.
  useEffect(() => {
    if (!showInfo) return;
    api.apps().then((a) => setNames(Object.fromEntries([...a.owned, ...a.shared].map((x) => [x.id, x.name]))), () => {});
  }, [showInfo]);

  const leave = () => {
    if (!app || !confirm(`Remove ${app.name} from your apps? What you added stays in it, and someone in it can invite you again.`)) return;
    api.leaveApp(app.id).then(() => location.assign("/"), (e: Error) => showNotice(e.message));
  };

  const reload = useCallback(() => {
    setLaunch(null);
    setStarted(false);
    setDidntStart(false);
    setAppError(null);
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    let live = true;
    setLoadError(null);
    Promise.all([api.app(appId), api.launch(appId, previewDeploymentId, spaceId)]).then(
      ([a, l]) => {
        if (!live) return;
        setApp(a);
        setLaunch(l);
        recordOpened(appId);
      },
      (e: Error) => {
        if (!live) return;
        failed(e);
        api.app(appId).then((a) => live && setApp(a), () => {});
      },
    );
    return () => {
      live = false;
    };
  }, [appId, previewDeploymentId, reloadKey, spaceId]);

  // What this person lets the app have (ADR-046). The app doesn't load until they've answered about their name and picture.
  const [permissions, setPermissions] = useState<Permissions | null>(null);
  const locationRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!launch) return;
    setPermissions(launch.permissions);
    locationRef.current = launch.permissions.location;
  }, [launch]);
  const asking = launch?.permissions.profile === null;
  const permit = (body: { profile?: boolean; location?: boolean }) => {
    if (body.location !== undefined) locationRef.current = body.location;
    setPermissions((p) => p && { ...p, ...body });
    // A new name (or none) reaches the app when it starts again.
    api.setPermissions(appId, body).then(() => body.profile !== undefined && reload(), (e: Error) => (showNotice(e.message), reload()));
  };

  useEffect(() => {
    if (!app || !launch || !iframe.current) return; // no iframe until they've said whether to share their name
    const stop = hostBridge({
      iframe: iframe.current,
      apiUrl: location.origin,
      token: { token: launch.appToken, expiresAt: launch.appTokenExpiresAt },
      refreshToken: async () => {
        const fresh = await api.token(app.id, previewDeploymentId, launch.space?.id).catch((e: Error) => {
          // It went live while they had it open: the same question as on opening it.
          if (e instanceof ApiError && e.code === "privacy_changed") (setLaunch(null), failed(e), void api.app(app.id).then(setApp, () => {}));
          throw e;
        });
        return { token: fresh.appToken, expiresAt: fresh.appTokenExpiresAt };
      },
      user: launch.user,
      app: { id: app.id, name: app.name, role: launch.role, env: launch.env, deploymentNumber: launch.deployment.number },
      device: launch.capabilities.device,
      location: { allowed: () => locationRef.current, save: (allowed) => permit({ location: allowed }) },
      onHome: () => navigate("/"),
      onTitle: setTitle,
      onStarted: () => setStarted(true),
      onAppError: setAppError,
      people: peopleRef.current,
      onPeopleChanged: () => void checkIntroductions(),
      onNotice: showNotice,
      space: launch.space,
      openSpace: async (id) => {
        await api.launch(app.id, previewDeploymentId, id); // checks they're in it before reloading
        setSpaceId(id);
        reload();
      },
    });
    // An app that never says hello failed to load or crashed while starting.
    const timer = setTimeout(() => setDidntStart(true), START_TIMEOUT_MS);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [app, launch, asking, previewDeploymentId]);

  useEffect(() => {
    if (started) setDidntStart(false);
  }, [started]);

  useEffect(() => {
    document.title = title ?? app?.name ?? NAME;
    return () => {
      document.title = NAME;
    };
  }, [title, app]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setAppError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const goBack = () =>
    run("Going back", async () => {
      const prev = previousVersion(await api.deployments(appId), app?.liveDeploymentNumber ?? null);
      if (!prev) throw new Error("There's no earlier version to go back to.");
      await api.promote(appId, prev.id);
      reload();
    });

  const pending = app && !preview && isAdmin(app.role) ? pendingVersion(app) : null;
  const tryPending = () =>
    run(pending?.status === "source_only" ? "Building" : "Opening", async () => {
      if (!pending) return;
      if (pending.status === "source_only") {
        const result = await buildDeployment(pending.id, setBusy);
        if (!result.ok) throw new Error(`Version ${pending.number} didn't build. See the app page for details.`);
      }
      navigate(`/apps/${appId}/preview/${pending.id}`);
    });

  const useThisVersion = () =>
    run("Making it live", async () => {
      await api.promote(appId, previewDeploymentId!);
      navigate(`/apps/${appId}`);
    });

  const canGoBack = app && isAdmin(app.role) && !preview && (app.liveDeploymentNumber ?? 0) > 1;
  const crashed = didntStart && !started;

  return (
    <div className="relative flex h-full flex-col">
      {peopleSheet}
      {reporting && app && <ReportAppSheet app={app} done={() => setReporting(false)} />}
      {notice && (
        <div key={notice.key} role="status" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <p className="rounded-full bg-ink px-4 py-2.5 text-[14px] font-semibold text-surface shadow-xl">{notice.text}</p>
        </div>
      )}
      {/* The hub's bar: the way back on the left, the app's name, and its icon, which opens the app's panel. */}
      <header className="relative z-20 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
        <Link
          to="/"
          className="flex h-9 items-center gap-0.5 rounded-[11px] bg-brand pr-3.5 pl-2 text-[15px] font-bold text-white shadow-[0_3px_10px_-4px_var(--brand)] transition hover:brightness-110 active:scale-[0.97]"
        >
          <ChevronLeft className="size-4" strokeWidth={2.6} /> Home
        </Link>
        <span className="flex-1 truncate text-center text-[15px] font-semibold">{title ?? app?.name}</span>
        <button aria-label={`${app?.name ?? "App"} menu`} aria-expanded={showInfo} onClick={() => setShowInfo((v) => !v)} className="rounded-xl transition hover:scale-105 active:scale-95">
          {app ? <AppIcon app={app} size={36} /> : <span className="block size-9" />}
        </button>
        {showInfo && app && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setShowInfo(false)} />
            <div className="absolute top-[52px] right-3 z-20 max-h-[calc(100dvh-72px)] w-80 overflow-y-auto rounded-3xl bg-menu shadow-[0_24px_60px_-20px_rgba(0,0,0,0.4),0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-line">
              <div className="flex items-center gap-3 border-b border-line bg-brand/[0.08] px-5 py-4">
                <AppIcon app={app} size={40} />
                <div className="min-w-0">
                  <p className="truncate font-bold">{app.name}</p>
                  <p className="text-[13px] text-muted">
                    {launch ? `Version ${launch.deployment.number}` : "Version"}
                    {app.role === "owner" ? "" : ", shared with you"}
                  </p>
                </div>
              </div>
              <div className="px-5 py-1">
                <MenuRow icon={<RotateCw className="size-[17px]" />} label="Reload" onClick={() => { setShowInfo(false); reload(); }} />
                {!preview && <MenuRow icon={<Users className="size-[17px]" />} label="People" onClick={() => { setShowInfo(false); void peopleRef.current.open(); }} />}
                {isAdmin(app.role) && <MenuRow icon={<Code2 className="size-[17px]" />} label="Edit code" to={`/apps/${app.id}/code`} />}
                {isAdmin(app.role) && <MenuRow icon={<SlidersHorizontal className="size-[17px]" />} label="App page" to={`/apps/${app.id}/manage`} />}
                {app.role !== "owner" && <MenuRow icon={<LogOut className="size-[17px]" />} label="Remove from my apps" onClick={leave} />}
                {(app.role !== "owner" || app.copy) && <MenuRow icon={<Flag className="size-[17px]" />} label={`Report ${app.name}`} onClick={() => { setShowInfo(false); setReporting(true); }} />}
              </div>
              {launch && permissions && !asking && (app.role !== "owner" || launch.capabilities.device.includes("location")) && (
                <div className="space-y-3 border-t border-line px-5 py-4">
                  <p className="text-[13px] font-semibold text-muted">What {app.name} gets</p>
                  {app.role !== "owner" && <PermissionRow label="Your name and picture" on={!!permissions.profile} set={(profile) => permit({ profile })} />}
                  {launch.capabilities.device.includes("location") && <PermissionRow label="Your location" on={!!permissions.location} set={(location) => permit({ location })} />}
                </div>
              )}
              {launch && (
                <div className="space-y-2 border-t border-line px-5 py-4">
                  <p className="flex items-center gap-1.5 text-[13px] font-semibold text-muted">
                    <Info className="size-3.5" /> About {app.name}
                  </p>
                  <AgeLine app={app} />
                  {app.privacy && <PrivacyLines lines={app.privacy.lines} />}
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted">What the people who run it did</summary>
                    <div className="mt-2"><Activity appId={app.id} /></div>
                  </details>
                  <a href={api.myDataUrl(app.id)} download className="block text-sm text-muted underline">Download what you added</a>
                  <CapabilityList capabilities={launch.capabilities} appName={(id) => names[id]} />
                </div>
              )}
            </div>
          </>
        )}
      </header>

      {preview && launch && (
        <Banner tone="draft">
          <span className="flex-1">
            Trying <strong>version {launch.deployment.number}</strong>. It uses test data, so your real data is untouched.
          </span>
          <button className={subtleButtonClass} onClick={() => navigate(`/apps/${appId}`)} disabled={!!busy}>
            Back to live
          </button>
          <button className={buttonClass} onClick={useThisVersion} disabled={!!busy}>
            {busy ?? "Use this version"}
          </button>
        </Banner>
      )}
      {pending && (
        <Banner tone="new">
          <Sparkles className="size-4 shrink-0" />
          <span className="flex-1 truncate">
            <strong>Version {pending.number}</strong> is ready to try{pending.message ? `: ${pending.message}` : ""}
          </span>
          <button className={buttonClass} onClick={tryPending} disabled={!!busy}>
            {busy ?? (pending.status === "source_only" ? "Build and try" : "Try it")}
          </button>
        </Banner>
      )}

      {loadError?.changes && app ? (
        <PrivacyChanged app={app} changes={loadError.changes} agreed={reload} leave={leave} />
      ) : loadError ? (
        <div className="mx-auto w-full max-w-md p-6">
          <Notice tone={loadError.status === 404 ? "neutral" : "error"}>
            <p>{loadError.message}</p>
            {app && isAdmin(app.role) && (
              <Link to={`/apps/${app.id}/manage`} className="mt-2 inline-block font-medium underline">
                Open the app page
              </Link>
            )}
          </Notice>
        </div>
      ) : !launch ? (
        <div className="grid flex-1 place-items-center">
          <Spinner label="Opening" />
        </div>
      ) : asking && app ? (
        <AskToShare app={app} account={account} answer={(profile) => permit({ profile })} />
      ) : (
        <>
          <iframe
            ref={iframe}
            key={`${launch.deployment.id}-${reloadKey}`}
            title={app?.name ?? "App"}
            src={launch.bundle.baseUrl}
            sandbox="allow-scripts allow-forms"
            className={`w-full flex-1 border-0 bg-white ${crashed ? "hidden" : ""}`}
          />
          {crashed && (
            <div className="mx-auto w-full max-w-md space-y-3 p-6">
              <Notice tone="error">
                <p className="font-medium">This app didn't start.</p>
                <p className="mt-1">{appError ?? "It may have a bug in this version."}</p>
              </Notice>
              <div className="flex gap-2">
                {canGoBack && (
                  <button className={buttonClass} onClick={goBack} disabled={!!busy}>
                    {busy ?? "Go back to the previous version"}
                  </button>
                )}
                <button className={subtleButtonClass} onClick={reload}>
                  Reload
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {appError && !crashed && (
        <div role="alert" className="absolute inset-x-3 bottom-3 mx-auto flex max-w-lg items-start gap-3 rounded-2xl bg-slate-900 p-3 text-sm text-white shadow-lg dark:bg-slate-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" />
          <div className="flex-1 space-y-2">
            <p>
              Something went wrong in this app. {isAdmin(app?.role ?? "member") ? "It's been recorded for whoever builds it." : app?.privacy?.sealed ? "The owner can see that it happened." : "The owner can see it."}
            </p>
            <p className="truncate text-xs text-slate-400">{appError}</p>
            <div className="flex gap-2">
              {canGoBack && (
                <button className="rounded-lg bg-white px-2.5 py-1 font-medium text-slate-900" onClick={goBack} disabled={!!busy}>
                  {busy ?? "Go back to the previous version"}
                </button>
              )}
              <button className="rounded-lg px-2.5 py-1 font-medium hover:bg-slate-700" onClick={reload}>
                Reload
              </button>
            </div>
          </div>
          <button aria-label="Dismiss" onClick={() => setAppError(null)} className="rounded-lg p-1 hover:bg-slate-700">
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function Banner({ tone, children }: { tone: "new" | "draft"; children: React.ReactNode }) {
  const styles =
    tone === "draft"
      ? "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"
      : "bg-brand/10 text-ink";
  return <div className={`flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 text-sm ${styles}`}>{children}</div>;
}

/** A row in the app's panel: label on the left, a quiet icon on the right. */
function PermissionRow({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <div className="flex items-center gap-3 text-[14.5px] font-medium">
      <span className="flex-1">{label}</span>
      <Switch checked={on} onChange={set} label={label} />
    </div>
  );
}

/** The first time someone opens an app another person made: does it get their name and picture? It opens either way. */
function AskToShare({ app, account, answer }: { app: App; account: Account; answer: (share: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const choose = (share: boolean) => (setBusy(true), answer(share));
  const name = account.displayName?.trim() || account.email.split("@")[0]!;
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-6">
      <div className="w-full max-w-[380px]">
        <AppIcon app={app} size={56} />
        <h1 className="mt-5 text-[24px] leading-tight font-bold text-balance">Share your name and picture with {app.name}?</h1>
        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-tile p-3.5 ring-1 ring-line">
          <Avatar person={{ id: account.id, name, picture: account.picture }} size={40} />
          <span className="truncate text-[16px] font-semibold">{name}</span>
        </div>
        <p className="mt-4 text-[14.5px] text-muted">
          Without it, you're “Someone” in the app. You can change this later from the app's menu.
        </p>
        {app.privacy && <div className="mt-4"><PrivacyLines lines={app.privacy.lines} /></div>}
        <div className="mt-6 space-y-2">
          <button className={`${buttonClass} w-full justify-center py-3`} disabled={busy} onClick={() => choose(true)}>Share and open</button>
          <button className={`${subtleButtonClass} w-full justify-center py-3`} disabled={busy} onClick={() => choose(false)}>Open without sharing</button>
        </div>
      </div>
    </div>
  );
}

/** The live version shows more than the last one they said yes to: it doesn't open until they've seen what changed (ADR-053). */
function PrivacyChanged({ app, changes, agreed, leave }: { app: App; changes: string[]; agreed: () => void; leave: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const yes = () => {
    setBusy(true);
    api.agree(app.id, app.liveDeploymentId!).then(agreed, (e: Error) => (setError(e.message), setBusy(false)));
  };
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-6">
      <div className="w-full max-w-[400px]">
        <AppIcon app={app} size={56} />
        <h1 className="mt-5 text-[24px] leading-tight font-bold text-balance">{app.name} changed who can see what you add</h1>
        <div className="mt-5"><PrivacyLines title="From now on" lines={changes} /></div>
        <p className="mt-4 text-[14.5px] text-muted">What you already added is still shown only to the people who could see it before.</p>
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        <div className="mt-6 space-y-2">
          <button className={`${buttonClass} w-full justify-center py-3`} disabled={busy} onClick={yes}>That's fine, open it</button>
          <button className={`${subtleButtonClass} w-full justify-center py-3`} onClick={() => navigate("/")}>Not now</button>
        </div>
        <p className="mt-5 flex justify-center gap-5 text-[13.5px] text-muted">
          <a href={api.myDataUrl(app.id)} download className="underline">Download what you added</a>
          <button className="underline" onClick={leave}>Remove from my apps</button>
        </p>
      </div>
    </div>
  );
}

function MenuRow({ icon, label, onClick, to }: { icon: React.ReactNode; label: string; onClick?: () => void; to?: string }) {
  const cls = "flex h-12 w-full items-center gap-3 border-b border-line text-[15px] font-medium last:border-0 hover:text-brand";
  const body = (
    <>
      <span className="flex-1 text-left">{label}</span>
      <span className="text-muted">{icon}</span>
    </>
  );
  return to ? (
    <Link to={to} className={cls}>
      {body}
    </Link>
  ) : (
    <button className={cls} onClick={onClick}>
      {body}
    </button>
  );
}
