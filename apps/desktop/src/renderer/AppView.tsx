import { ArrowDownToLine, CircleCheck, Code, Download, Eye, ExternalLink, FolderOpen, FolderSearch, RefreshCw, TriangleAlert, Upload } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { Account, AiApp, AppStatus, ErrorInfo, LibraryApp, RecordedError } from "../shared";
import { desktop } from "./api";
import { Button, Dialog, ErrorNotice, relativeTime, VIA } from "./components";
import { PreviewPanel } from "./PreviewPanel";

type Outcome = { kind: "pushed"; number: number; id: string; promoted: boolean; buildMs: number; changed: number } | { kind: "got"; number: number };

/** One app: either on this Mac (a tracked folder, kept in sync) or not (download it, or point at a folder you have). */
export function AppView(props: { app: LibraryApp; account: Account; status: AppStatus | null; onRefresh: () => void; onLibraryChanged: () => void }) {
  if (!props.app.dir) return <NotOnThisMac {...props} />;
  if (props.app.missing) return <MissingFolder {...props} />;
  return <OnThisMac {...props} />;
}

const AI_NAMES: Record<AiApp, string> = { claude: "Claude Code", codex: "Codex" };

/** Say what you want, and the folder opens in an AI with that written. The preview opens here, to watch it happen. */
function AskAi({ appId, fresh, onAsked, onError }: { appId: string; fresh: boolean; onAsked: () => void; onError: (message: string) => void }) {
  const [ais, setAis] = useState<AiApp[]>([]);
  const [wish, setWish] = useState("");
  useEffect(() => void desktop.aiApps().then((r) => r.ok && setAis(r.value)), []);
  const label = fresh ? "What do you want to make?" : "What do you want to change?";
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</h2>
      <textarea
        value={wish}
        onChange={(e) => setWish(e.target.value)}
        rows={3}
        maxLength={5000}
        aria-label={label}
        placeholder={fresh ? "An app where…" : "Make the list show the newest first, and…"}
        className="w-full rounded-md border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-700"
      />
      <div className="flex flex-wrap items-center gap-2">
        {ais.map((ai) => (
          <Button
            key={ai}
            disabled={!wish.trim()}
            onClick={async () => {
              const r = await desktop.askAi(appId, ai, wish);
              if (r.ok) onAsked();
              else onError(r.error.message);
            }}
          >
            Ask {AI_NAMES[ai]}
          </Button>
        ))}
        <span className="text-slate-500">
          {ais.length ? "Opens this folder there with your words written. You press send." : "Get the Claude app or the ChatGPT app to have an AI write it, or open the folder in your editor."}
        </span>
      </div>
    </section>
  );
}

function NotOnThisMac({ app, onLibraryChanged }: { app: LibraryApp; onLibraryChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const run = async (action: "download" | "locate") => {
    const r = await desktop[action](app.id);
    if (!r.ok) setError(r.error.message);
    else if (r.value) onLibraryChanged();
  };
  return (
    <Shell title={app.name} subtitle="Not on this Mac">
      <p className="text-slate-600 dark:text-slate-400">Get this app's code onto your Mac to edit it in any editor. Lineform keeps the folder in sync.</p>
      <div className="flex gap-2">
        <Button primary onClick={() => run("download")}>
          <Download className="size-4" /> Download to this Mac…
        </Button>
        <Button onClick={() => run("locate")}>
          <FolderSearch className="size-4" /> I already have it: choose folder…
        </Button>
      </div>
      {error && <ErrorNotice message={error} onDismiss={() => setError(null)} />}
    </Shell>
  );
}

function MissingFolder({ app, onLibraryChanged }: { app: LibraryApp; onLibraryChanged: () => void }) {
  return (
    <Shell title={app.name} subtitle={app.dir ?? ""}>
      <ErrorNotice message="This app's folder is missing. It may have been moved, renamed or deleted." />
      <div className="flex gap-2">
        <Button primary onClick={async () => (await desktop.locate(app.id)).ok && onLibraryChanged()}>
          <FolderSearch className="size-4" /> Choose its new location…
        </Button>
        <Button onClick={async () => (await desktop.untrack(app.id), onLibraryChanged())}>Stop tracking</Button>
      </div>
    </Shell>
  );
}

function OnThisMac({ app, account, status, onRefresh, onLibraryChanged }: { app: LibraryApp; account: Account; status: AppStatus | null; onRefresh: () => void; onLibraryChanged: () => void }) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState<ErrorInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [makeLive, setMakeLive] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState<number | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);

  useEffect(() => desktop.onProgress((id, step) => id === app.id && setBusy(step)), [app.id]);

  // A result is about a specific version; once a newer one appears, it's out of date.
  const latestNumber = status?.latest?.number;
  useEffect(() => {
    setOutcome((o) => (o && latestNumber !== undefined && latestNumber !== o.number ? null : o));
  }, [latestNumber]);

  const changes = status?.changes ?? [];
  const latest = status?.latest;
  const behind = !!status?.behind;
  const hasVersions = !!status?.deployments.length;
  const open = (path: string) => status && desktop.openUrl(`${status.apiUrl}${path}`);

  async function doPush(force = false) {
    setError(null);
    setOutcome(null);
    setBusy("Starting");
    const r = await desktop.push(app.id, { message: message.trim() || undefined, promote: makeLive, force });
    setBusy(null);
    if (!r.ok) {
      if (r.error.kind === "conflict") setConflict(r.error.latestNumber);
      else setError(r.error);
    } else if (r.value.pushed) {
      const v = r.value;
      setOutcome({ kind: "pushed", number: v.deployment.number, id: v.deployment.id, promoted: v.promoted, buildMs: v.buildMs, changed: v.changed });
      setMessage("");
    }
    onRefresh();
  }

  async function doGet(number?: number, discardLocal = false) {
    setError(null);
    setOutcome(null);
    setBusy("Getting version");
    const r = await desktop.pull(app.id, { number, discardLocal });
    setBusy(null);
    if (!r.ok) {
      if (r.error.kind === "local-changes") setConfirmDiscard(r.error.targetNumber);
      else setError(r.error);
    } else setOutcome({ kind: "got", number: r.value.target.number });
    onRefresh();
  }

  async function act(label: string, fn: () => Promise<{ ok: boolean; error?: ErrorInfo }>) {
    setError(null);
    setBusy(label);
    const r = await fn();
    setBusy(null);
    if (!r.ok && r.error) setError(r.error);
    onRefresh();
  }

  return (
    <Shell
      title={app.name}
      subtitle={app.dir!.replace(/^\/Users\/[^/]+/, "~")}
      side={previewOpen ? <PreviewPanel app={app} account={account} /> : undefined}
      actions={
        <>
          <Button onClick={() => setPreviewOpen((o) => !o)} className={previewOpen ? "border-sky-500 text-sky-700 dark:text-sky-300" : ""} aria-pressed={previewOpen}>
            <Eye className="size-4" /> Live preview
          </Button>
          <Button onClick={() => desktop.openInEditor(app.id)}>
            <Code className="size-4" /> Open in editor
          </Button>
          <Button onClick={() => desktop.reveal(app.id)} title="Show in Finder" aria-label="Show in Finder">
            <FolderOpen className="size-4" />
          </Button>
          <Button onClick={() => open(`/apps/${app.id}`)} title="Open in Lineform" aria-label="Open in Lineform" disabled={!status?.live}>
            <ExternalLink className="size-4" />
          </Button>
          <Button onClick={onRefresh} title="Check for changes" aria-label="Refresh">
            <RefreshCw className="size-4" />
          </Button>
        </>
      }
    >
      {/* Sync state: exactly one of these applies */}
      {!status ? (
        <p className="text-slate-500">Checking…</p>
      ) : changes.length && behind ? (
        <Banner tone="warn">
          <TriangleAlert className="size-4 shrink-0" />
          <span className="flex-1">
            <strong>Version {latest?.number}</strong> was saved elsewhere ({VIA[latest!.createdVia] ?? latest!.createdVia}
            {latest?.message ? `: ${latest.message}` : ""}) since your folder's version {status.base?.number}, and you changed files here. Which should win?
          </span>
          <Button onClick={() => doPush(true)} disabled={!!busy}>
            <Upload className="size-4" /> Upload mine
          </Button>
          <Button onClick={() => setConfirmDiscard(latest!.number)} disabled={!!busy}>
            Discard mine and get version {latest?.number}
          </Button>
        </Banner>
      ) : behind ? (
        <Banner tone="info">
          <ArrowDownToLine className="size-4 shrink-0" />
          <span className="flex-1">
            <strong>Version {latest?.number}</strong> is available ({VIA[latest!.createdVia] ?? latest!.createdVia}
            {latest?.message ? `: ${latest.message}` : ""}). Your folder has version {status.base?.number}.
          </span>
          <Button primary onClick={() => doGet()} disabled={!!busy}>
            Get version {latest?.number}
          </Button>
        </Banner>
      ) : !changes.length && hasVersions ? (
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
          <CircleCheck className="size-4 text-emerald-600" /> Up to date with version {status.base?.number ?? latest?.number}
          {status.live && ` · version ${status.live.number} is live`}
        </div>
      ) : null}

      {outcome?.kind === "pushed" && (
        <Banner tone="ok">
          <CircleCheck className="size-4 shrink-0" />
          <span className="flex-1">
            {outcome.promoted ? (
              <>
                <strong>Version {outcome.number}</strong> is live.
              </>
            ) : (
              <>
                Saved <strong>version {outcome.number}</strong> as a draft ({outcome.changed} file{outcome.changed === 1 ? "" : "s"}, built in {outcome.buildMs} ms).
              </>
            )}
          </span>
          {!outcome.promoted && (
            <>
              <Button onClick={() => open(`/apps/${app.id}/preview/${outcome.id}`)}>Try it</Button>
              <Button primary onClick={() => act("Making it live", () => desktop.promote(app.id, outcome.number)).then(() => setOutcome({ ...outcome, promoted: true }))}>
                Make live
              </Button>
            </>
          )}
        </Banner>
      )}
      {outcome?.kind === "got" && (
        <Banner tone="ok">
          <CircleCheck className="size-4 shrink-0" />
          <span className="flex-1">
            Your folder now has <strong>version {outcome.number}</strong>.
          </span>
        </Banner>
      )}
      {error && <ErrorNotice message={error.message} details={"details" in error ? error.details : undefined} onDismiss={() => setError(null)} />}

      <AskAi appId={app.id} fresh={!!status && !hasVersions} onAsked={() => setPreviewOpen(true)} onError={(message) => setError({ kind: "message", message })} />

      {/* Changes and push */}
      {status && (changes.length > 0 || !hasVersions) && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Changes in this folder <span className="text-slate-400">({changes.length})</span>
          </h2>
          <ul className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 font-mono text-xs dark:border-slate-800">
            {changes.map((c) => (
              <li key={c.path} className="flex items-center gap-3 border-b border-slate-100 px-3 py-1.5 last:border-0 dark:border-slate-800">
                <span className={`w-4 text-center font-bold ${c.kind === "added" ? "text-emerald-600" : c.kind === "deleted" ? "text-red-600" : "text-amber-600"}`}>
                  {c.kind === "added" ? "A" : c.kind === "deleted" ? "D" : "M"}
                </span>
                <span className={c.kind === "deleted" ? "text-slate-400 line-through" : ""}>{c.path}</span>
              </li>
            ))}
          </ul>
          {!behind && (
            <div className="flex items-center gap-2">
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="What changed? (optional)"
                maxLength={200}
                className="flex-1 rounded-md border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-700"
              />
              <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                <input type="checkbox" checked={makeLive} onChange={(e) => setMakeLive(e.target.checked)} /> Make it live
              </label>
              <Button primary onClick={() => doPush()} disabled={!!busy || (hasVersions && !changes.length)}>
                {busy ? `${busy}…` : "Push as new version"}
              </Button>
            </div>
          )}
        </section>
      )}
      {busy && (changes.length === 0 || behind) && <p className="text-slate-500">{busy}…</p>}

      {/* Versions */}
      {hasVersions && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Versions</h2>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {status!.deployments.map((d) => (
              <li key={d.id} className="group flex items-center gap-3 px-3 py-2 whitespace-nowrap">
                <span className="w-20 shrink-0 font-medium">Version {d.number}</span>
                <span className="w-32 shrink-0">
                  {d.live ? (
                    <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs text-white dark:bg-white dark:text-slate-900">Live</span>
                  ) : d.status === "ready" ? (
                    <span className="text-xs text-slate-500">Ready</span>
                  ) : d.status === "failed" ? (
                    <span className="text-xs text-red-600">Didn't build</span>
                  ) : (
                    <button className="text-xs font-medium text-amber-600 hover:underline" onClick={() => act(`Building version ${d.number}`, () => desktop.buildVersion(app.id, d.number))} disabled={!!busy}>
                      Needs build · Build
                    </button>
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-400">{d.message ?? ""}</span>
                <span className="truncate text-xs text-slate-400">
                  {VIA[d.createdVia] ?? d.createdVia} · {relativeTime(d.createdAt)}
                  {status!.base?.id === d.id && " · in your folder"}
                </span>
                <span className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  {d.status === "ready" && (
                    <Button className="py-0.5" onClick={() => open(`/apps/${app.id}/preview/${d.id}`)}>
                      Try
                    </Button>
                  )}
                  {d.status === "ready" && !d.live && (
                    <Button className="py-0.5" onClick={() => act("Making it live", () => desktop.promote(app.id, d.number))}>
                      Make live
                    </Button>
                  )}
                  {status!.base?.id !== d.id && (
                    <Button className="py-0.5" onClick={() => doGet(d.number)} title="Replace your folder's files with this version">
                      Get
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="pt-2">
        <button className="text-xs text-slate-400 hover:text-slate-600" onClick={async () => (await desktop.untrack(app.id), onLibraryChanged())}>
          Stop tracking this folder (keeps the files)
        </button>
      </div>

      {confirmDiscard !== null && (
        <Dialog title={`Discard your changes?`} onClose={() => setConfirmDiscard(null)}>
          <p>
            Getting version {confirmDiscard} replaces the files in your folder. Your {changes.length} changed file{changes.length === 1 ? "" : "s"} will be lost:
          </p>
          <ul className="max-h-32 overflow-y-auto font-mono text-xs text-slate-600 dark:text-slate-400">
            {changes.map((c) => (
              <li key={c.path}>{c.path}</li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirmDiscard(null)}>Keep my changes</Button>
            <Button primary className="bg-red-600 hover:bg-red-500" onClick={() => (setConfirmDiscard(null), doGet(confirmDiscard, true))}>
              Discard and get version {confirmDiscard}
            </Button>
          </div>
        </Dialog>
      )}
      {conflict !== null && (
        <Dialog title="The app changed" onClose={() => setConflict(null)}>
          <p>
            <strong>Version {conflict}</strong> was saved elsewhere since your folder's version {status?.base?.number}. Which should win?
          </p>
          <div className="space-y-2">
            <Button primary className="w-full justify-center" onClick={() => (setConflict(null), doPush(true))}>
              Upload mine (it becomes the newest version)
            </Button>
            <Button className="w-full justify-center" onClick={() => (setConflict(null), setConfirmDiscard(conflict))}>
              Discard mine and get version {conflict}
            </Button>
            <p className="text-xs text-slate-500">Nothing is merged. Either way, every version stays in the history.</p>
          </div>
        </Dialog>
      )}
      <Problems appId={app.id} />
    </Shell>
  );
}

function Banner({ tone, children }: { tone: "ok" | "info" | "warn"; children: React.ReactNode }) {
  const styles = {
    ok: "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
    info: "bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100",
    warn: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
  }[tone];
  return <div className={`flex flex-wrap items-center gap-3 rounded-lg px-3 py-2 ${styles}`}>{children}</div>;
}

function Shell(props: { title: string; subtitle?: string; actions?: React.ReactNode; side?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="drag flex h-14 shrink-0 items-end gap-3 border-b border-slate-200 px-5 pb-2 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold">{props.title}</h1>
          {props.subtitle && <p className="truncate text-xs text-slate-500">{props.subtitle}</p>}
        </div>
        <div className="flex gap-1.5">{props.actions}</div>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto p-5">{props.children}</div>
        {props.side && <div className="w-[420px] shrink-0 border-l border-slate-200 dark:border-slate-800">{props.side}</div>}
      </div>
    </div>
  );
}

/** Errors people hit in the live app in the last 30 days (recorded automatically). */
function Problems({ appId }: { appId: string }) {
  const [errors, setErrors] = useState<RecordedError[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    desktop.appErrors(appId).then((r) => setErrors(r.ok ? r.value.errors : []));
  }, [appId]);
  if (!errors?.length) return null;
  return (
    <section className="mt-8 space-y-2">
      <h2 className="text-xs font-medium tracking-wide text-slate-500">Problems in the last 30 days</h2>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {errors.map((e) => (
          <li key={e.message} className="px-3 py-2">
            <button className="flex w-full items-start gap-2 text-left" onClick={() => setOpen(open === e.message ? null : e.message)}>
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{e.message}</span>
                <span className="text-xs text-slate-500">
                  {e.count}× · version{e.versions.length > 1 ? "s" : ""} {e.versions.join(", ")}
                  {e.surface ? ` · ${e.surface === "ios" ? "iPhone" : e.surface}` : ""} · {relativeTime(e.lastSeen)}
                </span>
              </span>
            </button>
            {open === e.message && e.stack && <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-2 text-xs whitespace-pre-wrap text-slate-100">{e.stack}</pre>}
          </li>
        ))}
      </ul>
    </section>
  );
}
