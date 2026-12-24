import { ChevronLeft, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, isAdmin, type Account, type App, type Launch } from "../api";
import { hostBridge } from "../bridge-host";
import { Notice, Spinner } from "../components";
import { Link, navigate } from "../router";

/** Runs one app full-window in a sandboxed iframe (opaque origin: no access to the shell, cookies or other apps). */
export function Runner({ appId, account, previewDeploymentId }: { appId: string; account: Account; previewDeploymentId?: string }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [app, setApp] = useState<App | null>(null);
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [title, setTitle] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([api.app(appId), api.launch(appId, previewDeploymentId)]).then(
      ([a, l]) => {
        if (!live) return;
        setApp(a);
        setLaunch(l);
      },
      (e: Error) => {
        if (!live) return;
        setError({ message: e.message, status: e instanceof ApiError ? e.status : undefined });
        api.app(appId).then((a) => live && setApp(a), () => {});
      },
    );
    return () => {
      live = false;
    };
  }, [appId, previewDeploymentId]);

  useEffect(() => {
    if (!app || !launch || !iframe.current) return;
    return hostBridge({
      iframe: iframe.current,
      app,
      account,
      launch,
      previewDeploymentId,
      onHome: () => navigate("/"),
      onTitle: setTitle,
    });
  }, [app, launch, account, previewDeploymentId]);

  useEffect(() => {
    document.title = title ?? app?.name ?? "Euclid";
    return () => {
      document.title = "Euclid";
    };
  }, [title, app]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-slate-200 px-2 dark:border-slate-800">
        <Link to="/" className="flex items-center rounded-lg px-1.5 py-1 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
          <ChevronLeft className="size-4" /> Library
        </Link>
        <span className="flex-1 truncate text-center text-sm font-medium">{title ?? app?.name}</span>
        {launch?.env === "preview" && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200">
            Preview #{launch.deployment.number}
          </span>
        )}
        {app && isAdmin(app.role) ? (
          <Link to={`/apps/${app.id}/develop`} aria-label="Develop" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <Wrench className="size-4" />
          </Link>
        ) : (
          <span className="w-16" />
        )}
      </header>
      {error ? (
        <div className="mx-auto w-full max-w-md p-6">
          <Notice tone={error.status === 404 ? "neutral" : "error"}>
            <p>{error.message}</p>
            {app && isAdmin(app.role) && (
              <Link to={`/apps/${app.id}/develop`} className="mt-2 inline-block font-medium underline">
                Open Develop
              </Link>
            )}
          </Notice>
        </div>
      ) : !launch ? (
        <div className="grid flex-1 place-items-center">
          <Spinner label="Opening" />
        </div>
      ) : (
        <iframe
          ref={iframe}
          title={app?.name ?? "App"}
          src={launch.bundle.baseUrl}
          sandbox="allow-scripts allow-forms"
          className="w-full flex-1 border-0 bg-white"
        />
      )}
    </div>
  );
}
