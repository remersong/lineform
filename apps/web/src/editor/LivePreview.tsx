import { NAME } from "../brand";
import type { PackageInfo } from "@lineform/builder";
import { SERVER_FILE, type Manifest } from "@lineform/contracts";
import { hostBridge, previewDocument, type Token } from "@lineform/shell-kit";
import { CardWorkbench, localDate } from "@lineform/shell-kit/card";
import { Monitor, Smartphone, TabletSmartphone, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Account, type App } from "../api";
import { buildInWorker } from "../build/client";
import { ConsolePanel, type ConsoleLine } from "./ConsolePanel";

const DEBOUNCE_MS = 500;

function base64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * The app as you type: the working copy is rebuilt in the background worker shortly after each pause, packed into
 * one self-contained page and shown in a sandboxed iframe. Data comes from a dev session: your
 * lineform.json as it is in the editor, preview data only. The app's server code runs in the same session, on Lineform.
 */
export function LivePreview(props: {
  app: App;
  files: () => Record<string, string>;
  rev: number;
  /** Each build's errors (empty when it builds), so the editor's Problems stay current while previewing. */
  onBuilt?: (errors: string[], warnings: string[]) => void;
  /** The app's npm packages, after each build that works. `lock`: what lineform.lock.json should be. */
  onPackages?: (lock: string | null, packages: PackageInfo[]) => void;
}) {
  const { app, files, rev } = props;
  const onBuilt = useRef(props.onBuilt);
  onBuilt.current = props.onBuilt;
  const onPackages = useRef(props.onPackages);
  onPackages.current = props.onPackages;
  const iframe = useRef<HTMLIFrameElement>(null);
  const [me, setMe] = useState<Account | null>(null);
  const [doc, setDoc] = useState<{ html: string; key: number; ms: number } | null>(null);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [manifest, setManifest] = useState<string | null>(null);
  const [token, setToken] = useState<Token | null>(null);
  const [hasServer, setHasServer] = useState(false);
  /** The lineform.json and server code the session has. A build with others updates it before it's shown. */
  const session = useRef("");
  const [device, setDevice] = useState<"phone" | "wide">("phone");
  // The app itself, or its library card (ADR-029) from the same build.
  const [view, setView] = useState<"app" | "card">("app");
  const [cardScript, setCardScript] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const latest = useRef(0);
  // Show on iPhone: each build also becomes your preview build, which the hub reloads.
  const [phone, setPhone] = useState<{ on: boolean; build?: number; error?: string }>({ on: false });
  const [consoleLines, setConsoleLines] = useState<ConsoleLine[]>([]);
  const lineKey = useRef(0);
  const addLine = (l: Omit<ConsoleLine, "key">) => setConsoleLines((all) => [...all.slice(-299), { ...l, key: String(++lineKey.current) }]);

  // With Show on iPhone on, also show what the app logs on the phone.
  useEffect(() => {
    if (!phone.on) return;
    let after = -1;
    const timer = setInterval(async () => {
      try {
        const r = await api.devConsole(app.id, Math.max(after, 0));
        if (after >= 0) for (const l of r.lines) addLine({ level: l.level, text: l.text, source: "iPhone" });
        after = r.seq; // the first poll only finds where we are
      } catch {}
    }, 2000);
    return () => clearInterval(timer);
  }, [phone.on, app.id]);
  // What the app's server prints. Checked while this tab is in front.
  useEffect(() => {
    if (!hasServer) return;
    let after = -1;
    const check = async () => {
      if (document.hidden) return;
      try {
        const { calls } = await api.serverCalls(app.id, "preview", Math.max(after, 0));
        if (after >= 0) for (const c of [...calls].reverse()) for (const l of c.lines.length ? c.lines : c.error ? [{ level: "error" as const, text: c.error }] : []) addLine({ level: l.level, text: l.text, source: "server" });
        after = Math.max(after, calls[0]?.id ?? 0); // the first check only finds where we are
      } catch {}
    };
    void check();
    const timer = setInterval(check, 2000);
    return () => clearInterval(timer);
  }, [hasServer, app.id]);
  const phoneOn = useRef(false);
  const lastBuild = useRef<{ files: Record<string, Uint8Array>; manifest: unknown } | null>(null);
  const sendToPhone = async () => {
    const b = lastBuild.current;
    if (!b || !phoneOn.current) return;
    try {
      const r = await api.devBuild(app.id, b.manifest, Object.entries(b.files).map(([path, bytes]) => ({ path, base64: base64(bytes) })));
      setPhone({ on: true, build: r.build });
    } catch (e) {
      setPhone({ on: true, error: (e as Error).message });
    }
  };

  useEffect(() => {
    api.me().then(setMe, () => {});
  }, []);

  // Rebuild shortly after typing pauses; ignore results that a newer build has overtaken.
  useEffect(() => {
    const ticket = ++latest.current;
    const timer = setTimeout(async () => {
      setBuilding(true);
      const started = performance.now();
      const result = await buildInWorker({ ...files() });
      if (ticket !== latest.current) return;
      setBuilding(false);
      onBuilt.current?.(result.ok ? [] : result.errors, result.warnings);
      if (!result.ok) return setErrors(result.errors);
      const server = result.files[SERVER_FILE] ? new TextDecoder().decode(result.files[SERVER_FILE]) : null;
      const wanted = JSON.stringify([result.manifest, server]);
      if (session.current !== wanted) {
        try {
          const r = await api.devToken(app.id, result.manifest, server);
          session.current = wanted;
          setToken({ token: r.appToken, expiresAt: r.appTokenExpiresAt });
        } catch (e) {
          return setErrors([`Couldn't start a preview session: ${(e as Error).message}`]);
        }
        if (ticket !== latest.current) return;
      }
      setHasServer(server !== null);
      setErrors(null);
      onPackages.current?.(result.lock, result.packages);
      setManifest(JSON.stringify(result.manifest));
      lastBuild.current = { files: result.files, manifest: result.manifest };
      setCardScript(result.files["card.html"] ? new TextDecoder().decode(result.files["card.html"]) : null);
      void sendToPhone();
      setDoc((d) => ({ html: previewDocument(result.files, location.origin, result.manifest.connects), key: (d?.key ?? 0) + 1, ms: Math.round(performance.now() - started) }));
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [rev, files, app.id]);

  useEffect(() => {
    if (!doc || !token || !me || !iframe.current) return;
    return hostBridge({
      iframe: iframe.current,
      apiUrl: location.origin,
      token,
      refreshToken: async () => {
        const r = await api.devToken(app.id, JSON.parse(manifest!));
        return { token: r.appToken, expiresAt: r.appTokenExpiresAt };
      },
      user: { id: me.id, displayName: me.displayName, email: me.email, picture: me.picture },
      app: { id: app.id, name: app.name, role: app.role, env: "preview", deploymentNumber: 0 },
      device: (JSON.parse(manifest!) as Manifest).device,
      onConsole: (level, text) => addLine({ level, text, source: "preview" }),
    });
  }, [doc, token, me, app, manifest]);

  // The card's data from test data, through the same preview session as the app.
  const loadCardData = useCallback(async () => {
    if (!token) throw new Error("No preview session yet");
    const res = await fetch(`${location.origin}/v1/card-data`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ date: localDate() }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return ((await res.json()) as { data: Record<string, unknown> }).data;
  }, [token]);
  const dark = typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-[#181818]">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 text-xs dark:border-[#333] dark:bg-[#252526]">
        <span role="tablist" aria-label="Preview" className="flex rounded bg-slate-200/70 p-0.5 dark:bg-[#333]">
          {(["app", "card"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              title={v === "card" ? "The card the library shows for this app (src/card.tsx)" : undefined}
              className={`rounded px-2 py-0.5 font-medium ${view === v ? "bg-white text-slate-900 shadow-sm dark:bg-[#1e1e1e] dark:text-slate-100" : "text-slate-500"}`}
            >
              {v === "app" ? "App" : "Card"}
            </button>
          ))}
        </span>
        <span className="text-slate-400">{building ? "updating…" : doc ? `built in ${doc.ms} ms` : ""}</span>
        <span className="flex-1" />
        <button
          onClick={() => {
            phoneOn.current = !phone.on;
            setPhone({ on: phoneOn.current });
            void sendToPhone();
          }}
          aria-pressed={phone.on}
          title={phone.error ?? `Send each build to ${NAME} on your iPhone (open it from the top of the library)`}
          className={`flex items-center gap-1 rounded px-1.5 py-0.5 ${phone.on ? (phone.error ? "bg-red-100 text-red-800" : "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200") : "hover:bg-slate-200 dark:hover:bg-[#333]"}`}
        >
          <TabletSmartphone className="size-3.5" />
          {phone.on ? (phone.error ? "iPhone: failed" : phone.build ? `On iPhone · build ${phone.build}` : "Sending…") : "Show on iPhone"}
        </button>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900 dark:text-amber-200" title="Your lineform.json from the editor, preview data only">
          Test data
        </span>
        <button aria-label="Phone size" onClick={() => setDevice("phone")} className={`rounded p-1 ${device === "phone" ? "bg-slate-200 dark:bg-[#333]" : ""}`}>
          <Smartphone className="size-3.5" />
        </button>
        <button aria-label="Full width" onClick={() => setDevice("wide")} className={`rounded p-1 ${device === "wide" ? "bg-slate-200 dark:bg-[#333]" : ""}`}>
          <Monitor className="size-3.5" />
        </button>
      </div>
      <div className="relative min-h-0 flex-1 p-3">
        {view === "card" && (
          <div className="absolute inset-3 overflow-hidden rounded-lg bg-[#ececee] dark:bg-[#121214]">
            <CardWorkbench
              html={cardScript}
              manifest={manifest ? (JSON.parse(manifest) as Manifest) : null}
              loadData={loadCardData}
              me={me?.id ?? ""}
              appName={app.name}
              rev={doc?.key ?? 0}
              dark={dark}
            />
          </div>
        )}
        <div className={`mx-auto h-full overflow-hidden bg-white ${view === "card" ? "invisible" : ""} ${device === "phone" ? "max-w-[390px] rounded-[28px] border-[6px] border-slate-800" : "rounded-lg border border-slate-200"}`}>
          {doc && token && (
            <iframe ref={iframe} key={doc.key} title={`${app.name} preview`} srcDoc={doc.html} sandbox="allow-scripts allow-forms" className="h-full w-full border-0" />
          )}
        </div>
        {errors && (
          <div role="alert" className="absolute inset-x-3 top-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 shadow dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            <div className="mb-1 flex items-center gap-2 font-medium">
              <TriangleAlert className="size-3.5" /> Doesn't build{doc ? ". Showing the last version that did." : "."}
            </div>
            <pre className="max-h-40 overflow-y-auto font-mono whitespace-pre-wrap">{errors.join("\n")}</pre>
          </div>
        )}
      </div>
      <ConsolePanel lines={consoleLines} onClear={() => setConsoleLines([])} />
    </div>
  );
}
