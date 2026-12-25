import { ChevronLeft, Info, Settings, Sparkles, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, isAdmin, type Account, type App, type Launch } from "../api";
import { hostBridge } from "@euclid/shell-kit";
import { buildDeployment } from "../build/client";
import { buttonClass, CapabilityList, Notice, Spinner, subtleButtonClass } from "../components";
import { Link, navigate } from "../router";
import { pendingVersion, previousVersion, recordOpened } from "../versions";

const START_TIMEOUT_MS = 10_000;

/** Runs one app full-window in a sandboxed iframe (opaque origin: no access to the shell, cookies or other apps). */
export function Runner({ appId, account, previewDeploymentId }: { appId: string; account: Account; previewDeploymentId?: string }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [app, setApp] = useState<App | null>(null);
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; status?: number } | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  const [didntStart, setDidntStart] = useState(false);
  const [appError, setAppError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const preview = !!previewDeploymentId;

  // Names for "Reads data from", for the apps this person can see.
  useEffect(() => {
    if (!showInfo) return;
    api.apps().then((a) => setNames(Object.fromEntries([...a.owned, ...a.shared].map((x) => [x.id, x.name]))), () => {});
  }, [showInfo]);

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
    Promise.all([api.app(appId), api.launch(appId, previewDeploymentId)]).then(
      ([a, l]) => {
        if (!live) return;
        setApp(a);
        setLaunch(l);
        recordOpened(appId);
      },
      (e: Error) => {
        if (!live) return;
        setLoadError({ message: e.message, status: e instanceof ApiError ? e.status : undefined });
        api.app(appId).then((a) => live && setApp(a), () => {});
      },
    );
    return () => {
      live = false;
    };
  }, [appId, previewDeploymentId, reloadKey]);

  useEffect(() => {
    if (!app || !launch || !iframe.current) return;
    const stop = hostBridge({
      iframe: iframe.current,
      apiUrl: location.origin,
      token: { token: launch.appToken, expiresAt: launch.appTokenExpiresAt },
      refreshToken: async () => {
        const fresh = await api.token(app.id, previewDeploymentId);
        return { token: fresh.appToken, expiresAt: fresh.appTokenExpiresAt };
      },
      user: { id: account.id, displayName: account.displayName, email: account.email },
      app: { id: app.id, name: app.name, role: launch.role, env: launch.env, deploymentNumber: launch.deployment.number },
      device: launch.capabilities.device,
      onHome: () => navigate("/"),
      onTitle: setTitle,
      onStarted: () => setStarted(true),
      onAppError: setAppError,
    });
    // An app that never says hello failed to load or crashed while starting.
    const timer = setTimeout(() => setDidntStart(true), START_TIMEOUT_MS);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [app, launch, account, previewDeploymentId]);

  useEffect(() => {
    if (started) setDidntStart(false);
  }, [started]);

  useEffect(() => {
    document.title = title ?? app?.name ?? "Euclid";
    return () => {
      document.title = "Euclid";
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
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-slate-200 px-2 dark:border-slate-800">
        <Link to="/" className="flex items-center rounded-lg px-1.5 py-1 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
          <ChevronLeft className="size-4" /> Library
        </Link>
        <span className="flex-1 truncate text-center text-sm font-medium">{title ?? app?.name}</span>
        <button
          aria-label="About this app"
          aria-expanded={showInfo}
          onClick={() => setShowInfo((v) => !v)}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Info className="size-4" />
        </button>
        {app && isAdmin(app.role) ? (
          <Link to={`/apps/${app.id}/manage`} aria-label="App settings" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <Settings className="size-4" />
          </Link>
        ) : (
          <span className="w-7" />
        )}
      </header>
      {showInfo && launch && (
        <div className="shrink-0 space-y-1 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <CapabilityList capabilities={launch.capabilities} appName={(id) => names[id]} />
        </div>
      )}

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

      {loadError ? (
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
              Something went wrong in this app. {isAdmin(app?.role ?? "member") ? "It's been recorded for whoever builds it." : "The owner can see it."}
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
      : "bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100";
  return <div className={`flex shrink-0 flex-wrap items-center gap-2 px-3 py-2 text-sm ${styles}`}>{children}</div>;
}
