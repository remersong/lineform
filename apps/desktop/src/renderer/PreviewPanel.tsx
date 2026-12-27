import type { Manifest } from "@lineform/contracts";
import { hostBridge, type Token } from "@lineform/shell-kit";
import { CardWorkbench, localDate } from "@lineform/shell-kit/card";
import { Monitor, Smartphone, TabletSmartphone, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Account, LibraryApp } from "../shared";
import { desktop } from "./api";
import { ConsolePanel, type ConsoleLine } from "./ConsolePanel";

type Built = { buildId: number; ms: number; at: number };

/**
 * The app running from your folder, rebuilt on every save (main process, native esbuild) and served from
 * lineform-preview://. It uses a dev session: your local lineform.json, test data only.
 */
export function PreviewPanel({ app, account }: { app: LibraryApp; account: Account }) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [manifest, setManifest] = useState<string | null>(null);
  const [token, setToken] = useState<Token | null>(null);
  const [device, setDevice] = useState<"phone" | "wide">("phone");
  // The app itself, or its library card (ADR-029) from the same build.
  const [view, setView] = useState<"app" | "card">("app");
  const [cardScript, setCardScript] = useState<string | null>(null);
  const [appError, setAppError] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [, tick] = useState(0);
  const [phone, setPhone] = useState<{ on: boolean; build?: number; error?: string }>({ on: false });
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>([]);
  const [hasServer, setHasServer] = useState(false);
  const lineKey = useRef(0);
  const addLine = (l: Omit<ConsoleLine, "key">) => setConsoleLines((all) => [...all.slice(-299), { ...l, key: String(++lineKey.current) }]);

  // With Show on iPhone on, also show what the app logs on the phone.
  useEffect(() => {
    if (!phone.on) return;
    let after = -1;
    const timer = setInterval(async () => {
      const r = await desktop.devConsole(app.id, Math.max(after, 0));
      if (!r.ok) return;
      if (after >= 0) for (const l of r.value.lines) addLine({ level: l.level, text: l.text, source: "iPhone" });
      after = r.value.seq; // the first poll only finds where we are
    }, 2000);
    return () => clearInterval(timer);
  }, [phone.on, app.id]);

  // What the app's server prints.
  useEffect(() => {
    if (!hasServer) return;
    let after = -1;
    const check = async () => {
      const r = await desktop.serverCalls(app.id, Math.max(after, 0));
      if (!r.ok) return;
      if (after >= 0) for (const c of [...r.value.calls].reverse()) for (const l of c.lines.length ? c.lines : c.error ? [{ level: "error" as const, text: c.error }] : []) addLine({ level: l.level, text: l.text, source: "server" });
      after = Math.max(after, r.value.calls[0]?.id ?? 0); // the first check only finds where we are
    };
    void check();
    const timer = setInterval(check, 2000);
    return () => clearInterval(timer);
  }, [hasServer, app.id]);

  useEffect(
    () =>
      desktop.onPreviewPhone((e) => {
        if (e.appId === app.id) setPhone((p) => (e.ok ? { on: p.on, build: e.build } : { on: p.on, error: e.error }));
      }),
    [app.id],
  );
  async function togglePhone() {
    const on = !phone.on;
    setPhone({ on });
    const r = await desktop.previewPhone(app.id, on);
    if (!r.ok) setPhone({ on, error: r.error.message });
    else if (r.value) setPhone({ on, build: r.value.build });
  }

  useEffect(() => {
    let live = true;
    const apply = (e: Parameters<Parameters<typeof desktop.onPreviewBuilt>[0]>[0]) => {
      if (!live || e.appId !== app.id) return;
      if (e.ok) {
        setBuilt({ buildId: e.buildId, ms: e.ms, at: Date.now() });
        setErrors(null);
        setAppError(null);
        setManifest(JSON.stringify(e.manifest));
        setCardScript(e.card);
        setHasServer(e.server);
      } else setErrors(e.errors);
    };
    const off = desktop.onPreviewBuilt(apply);
    desktop.previewStart(app.id).then((r) => (r.ok ? apply(r.value) : setErrors([r.error.message])));
    const clock = setInterval(() => tick((n) => n + 1), 5000); // keeps "updated … ago" fresh
    return () => {
      live = false;
      off();
      clearInterval(clock);
      desktop.previewStop(app.id);
    };
  }, [app.id]);

  // A dev session follows your local lineform.json: a new token whenever it changes.
  useEffect(() => {
    if (!manifest) return;
    desktop.devToken(app.id, JSON.parse(manifest)).then((r) => (r.ok ? (setToken(r.value), setTokenError(null)) : setTokenError(r.error.message)));
  }, [app.id, manifest]);

  useEffect(() => {
    if (!built || !token || !iframe.current) return;
    return hostBridge({
      iframe: iframe.current,
      apiUrl: account.apiUrl,
      token,
      refreshToken: async () => {
        const r = await desktop.devToken(app.id, JSON.parse(manifest!));
        if (!r.ok) throw new Error(r.error.message);
        return r.value;
      },
      user: { id: account.id, displayName: account.displayName, email: account.email, picture: account.picture },
      app: { id: app.id, name: app.name, role: app.role as "owner" | "admin", env: "preview", deploymentNumber: 0 },
      device: (JSON.parse(manifest!) as Manifest).device,
      onAppError: setAppError,
      onConsole: (level, text) => addLine({ level, text, source: "preview" }),
    });
  }, [built, token, account, app, manifest]);

  const ago = built ? Math.round((Date.now() - built.at) / 1000) : 0;
  const loadCardData = useCallback(async () => {
    if (!token) throw new Error("No preview session yet");
    const r = await desktop.cardData(app.id, token.token, localDate());
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  }, [app.id, token]);
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-900">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 text-xs dark:border-slate-800 dark:bg-slate-950">
        <span role="tablist" aria-label="Preview" className="flex rounded bg-slate-100 p-0.5 dark:bg-slate-800">
          {(["app", "card"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              title={v === "card" ? "The card the library shows for this app (src/card.tsx)" : "Live preview"}
              className={`rounded px-2 py-0.5 font-medium ${view === v ? "bg-white shadow-sm dark:bg-slate-950" : "text-slate-500"}`}
            >
              {v === "app" ? "App" : "Card"}
            </button>
          ))}
        </span>
        <span className="text-slate-400">
          {built ? `updated ${ago < 5 ? "just now" : `${ago}s ago`} · built in ${built.ms} ms` : "building…"}
        </span>
        <span className="flex-1" />
        <button
          onClick={togglePhone}
          aria-pressed={phone.on}
          title={phone.error ?? "Send each build to Lineform on your iPhone (open it from the top of the library)"}
          className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${phone.on ? (phone.error ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200") : "hover:bg-slate-100 active:bg-slate-200 dark:hover:bg-slate-800"}`}
        >
          <TabletSmartphone className="size-3.5" />
          {phone.on ? (phone.error ? "iPhone: failed" : phone.build ? `On iPhone · build ${phone.build}` : "Sending…") : "Show on iPhone"}
        </button>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200" title="Your local lineform.json, preview data only">
          Test data
        </span>
        <button aria-label="Phone size" title="Phone size" onClick={() => setDevice("phone")} className={`rounded p-1 ${device === "phone" ? "bg-slate-200 dark:bg-slate-800" : ""}`}>
          <Smartphone className="size-3.5" />
        </button>
        <button aria-label="Full width" title="Full width" onClick={() => setDevice("wide")} className={`rounded p-1 ${device === "wide" ? "bg-slate-200 dark:bg-slate-800" : ""}`}>
          <Monitor className="size-3.5" />
        </button>
      </div>
      <div className="relative min-h-0 flex-1 p-3">
        {view === "card" && (
          <div className="absolute inset-3 z-10 overflow-hidden rounded-lg bg-[#ececee] dark:bg-[#121214]">
            <CardWorkbench
              html={cardScript}
              src={`lineform-preview://${app.id}/card.html`}
              manifest={manifest ? (JSON.parse(manifest) as Manifest) : null}
              loadData={loadCardData}
              me={account.id}
              appName={app.name}
              rev={built?.buildId ?? 0}
              dark={dark}
            />
          </div>
        )}
        <div className={`mx-auto h-full overflow-hidden bg-white shadow-sm ${device === "phone" ? "max-w-[390px] rounded-[28px] border-[6px] border-slate-800" : "rounded-lg border border-slate-200 dark:border-slate-800"}`}>
          {built && token && (
            <iframe
              ref={iframe}
              key={built.buildId}
              title={`${app.name} preview`}
              src={`lineform-preview://${app.id}/index.html?b=${built.buildId}`}
              sandbox="allow-scripts allow-forms"
              className="h-full w-full border-0"
            />
          )}
        </div>
        {(errors || tokenError || appError) && (
          <div role="alert" className="absolute inset-x-3 top-3 space-y-1 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 shadow dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            <div className="flex items-center gap-2 font-medium">
              <TriangleAlert className="size-3.5" />
              <span className="flex-1">{errors ? "Doesn't build" + (built ? ". Showing the last version that did." : ".") : tokenError ? "Couldn't start a preview session" : "The app hit an error"}</span>
              {appError && !errors && (
                <button aria-label="Dismiss" onClick={() => setAppError(null)}>
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <pre className="max-h-40 overflow-y-auto font-mono whitespace-pre-wrap">{(errors ?? [tokenError ?? appError]).join("\n")}</pre>
          </div>
        )}
      </div>
      <ConsolePanel lines={consoleLines} onClear={() => setConsoleLines([])} />
    </div>
  );
}
