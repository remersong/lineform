import { hostBridge, previewDocument } from "@lineform/shell-kit";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Account, type App } from "../api";
import { Notice, Spinner } from "../components";
import { Link } from "../router";

const POLL_MS = 1500;
type Build = Awaited<ReturnType<typeof api.latestDevBuild>>;
type Line = Parameters<typeof api.sendConsole>[1][number];

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/**
 * The build you last sent with Show on iPhone, updating as you edit. The App Store version of the hub opens this in Safari
 * instead of running unfinished apps itself (docs/app-store.md). Test data only, and only for the app's owner and admins.
 */
export default function LivePage({ appId, account }: { appId: string; account: Account }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [app, setApp] = useState<App | null>(null);
  const [build, setBuild] = useState<Build | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [appError, setAppError] = useState<string | null>(null);
  const lines = useRef<Line[]>([]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let shown = 0;
    let known = false;
    const check = async () => {
      try {
        if (!document.hidden) {
          if (!known) {
            const a = await api.app(appId);
            if (!live) return;
            known = true;
            setApp(a);
          }
          if (lines.current.length) void api.sendConsole(appId, lines.current.splice(0, 100)).catch(() => {});
          if ((await api.devBuildStatus(appId)).build !== shown) {
            const next = await api.latestDevBuild(appId);
            if (!live) return;
            shown = next.build;
            setAppError(null);
            setBuild(next);
          }
          if (live) setProblem(null);
        }
      } catch (e) {
        if (!live) return;
        // Not theirs to preview: nothing will change by asking again. Anything else might.
        setProblem((e as Error).message);
        if (e instanceof ApiError && e.status === 403) return;
      }
      if (live) timer = setTimeout(check, POLL_MS);
    };
    void check();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [appId]);

  useEffect(() => {
    if (!app || !build || !iframe.current) return;
    return hostBridge({
      iframe: iframe.current,
      apiUrl: location.origin,
      token: { token: build.appToken, expiresAt: build.appTokenExpiresAt },
      refreshToken: async () => {
        const fresh = await api.devBuildToken(appId);
        return { token: fresh.appToken, expiresAt: fresh.appTokenExpiresAt };
      },
      user: { id: account.id, displayName: account.displayName, picture: account.picture },
      app: { id: app.id, name: app.name, role: build.role, env: "preview", deploymentNumber: 0 },
      device: build.capabilities.device,
      onAppError: setAppError,
      onConsole: (level, text) => {
        lines.current = [...lines.current, { level, text: text.slice(0, 2000), at: new Date().toISOString() }].slice(-200);
      },
    });
  }, [app, build, appId, account]);

  useEffect(() => {
    if (app) document.title = `${app.name} preview`;
  }, [app]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 text-[14px]">
        <span className="min-w-0 flex-1 truncate">
          <strong>{app?.name ?? "Preview"}</strong>
          {build && <span className="text-muted">, build {build.build} with test data</span>}
        </span>
        <Link to="/" className="font-semibold text-brand">
          Home
        </Link>
      </header>
      {problem && (
        <div className="p-4">
          <Notice tone={build ? "neutral" : "error"}>{problem}</Notice>
        </div>
      )}
      {app && build ? (
        <iframe
          ref={iframe}
          key={build.build}
          title={`${app.name} preview`}
          srcDoc={previewDocument(Object.fromEntries(build.files.map((f) => [f.path, bytesOf(f.base64)])), location.origin, build.capabilities.connects)}
          sandbox="allow-scripts allow-forms"
          className="w-full flex-1 border-0 bg-white"
        />
      ) : (
        !problem && (
          <div className="grid flex-1 place-items-center">
            <Spinner label="Opening the preview" />
          </div>
        )
      )}
      {appError && (
        <p role="alert" className="shrink-0 bg-slate-900 px-4 py-3 text-[13px] text-white">
          {appError}
        </p>
      )}
    </div>
  );
}
