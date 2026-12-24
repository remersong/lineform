import type { App, PullResult } from "@euclid/local";
import { ArrowDownToLine, CircleCheck, Code, ExternalLink, FolderOpen, RefreshCw, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ErrorInfo, Folder, FolderStatus } from "../shared";
import { desktop } from "./api";
import { Button, Dialog, ErrorNotice, relativeTime, VIA } from "./components";

type Outcome =
  | { kind: "pushed"; number: number; id: string; promoted: boolean; buildMs: number; changed: number }
  | { kind: "pulled"; result: PullResult };

export function FolderView({ folder, onChanged, onRemoved }: { folder: Folder; onChanged: () => void; onRemoved: () => void }) {
  const [state, setState] = useState<FolderStatus | null>(null);
  const [error, setError] = useState<ErrorInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [makeLive, setMakeLive] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    if (!folder.appId || folder.missing) return;
    const r = await desktop.status(folder.dir);
    if (r.ok) setState(r.value);
    else setError(r.error);
  }, [folder]);

  useEffect(() => {
    refresh();
    const offChange = desktop.onFolderChanged((dir) => dir === folder.dir && refresh());
    const offProgress = desktop.onProgress((dir, step) => dir === folder.dir && setBusy(step));
    return () => {
      offChange();
      offProgress();
    };
  }, [folder.dir, refresh]);

  async function doPush(force = false) {
    setError(null);
    setOutcome(null);
    setBusy("Starting");
    const r = await desktop.push(folder.dir, { message: message.trim() || undefined, promote: makeLive, force });
    setBusy(null);
    if (!r.ok) {
      if (r.error.kind === "conflict") setConflict(r.error.latestNumber);
      else setError(r.error);
    } else if (r.value.pushed) {
      const v = r.value;
      setOutcome({ kind: "pushed", number: v.deployment.number, id: v.deployment.id, promoted: v.promoted, buildMs: v.buildMs, changed: v.changed });
      setMessage("");
    }
    refresh();
  }

  async function doPull(opts: { number?: number; force?: boolean } = {}) {
    setError(null);
    setOutcome(null);
    setBusy("Pulling");
    const r = await desktop.pull(folder.dir, opts);
    setBusy(null);
    if (!r.ok) setError(r.error);
    else setOutcome({ kind: "pulled", result: r.value });
    refresh();
  }

  async function doBuild(number: number) {
    setError(null);
    setBusy(`Building version ${number}`);
    const r = await desktop.buildVersion(folder.dir, number);
    setBusy(null);
    if (!r.ok) setError(r.error);
    refresh();
  }

  async function doPromote(number: number) {
    setError(null);
    const r = await desktop.promote(folder.dir, number);
    if (!r.ok) setError(r.error);
    refresh();
  }

  const open = (path: string) => state && desktop.openUrl(`${state.apiUrl}${path}`);

  if (folder.missing) {
    return (
      <Shell title={folder.name} subtitle={folder.dir}>
        <ErrorNotice message="This folder no longer exists. It may have been moved or deleted." />
        <Button onClick={async () => (await desktop.removeFolder(folder.dir), onRemoved())}>Remove from list</Button>
      </Shell>
    );
  }
  if (!folder.appId) return <LinkFolder folder={folder} onLinked={onChanged} onRemoved={onRemoved} />;

  const changes = state?.changes ?? [];
  const hasVersions = !!state?.deployments.length;

  return (
    <Shell
      title={folder.name}
      subtitle={folder.dir.replace(/^\/Users\/[^/]+/, "~")}
      actions={
        <>
          <Button onClick={() => desktop.openInEditor(folder.dir)}>
            <Code className="size-4" /> Open in editor
          </Button>
          <Button onClick={() => desktop.reveal(folder.dir)} title="Show in Finder">
            <FolderOpen className="size-4" />
          </Button>
          <Button onClick={() => open(`/apps/${state?.appId}`)} title="Open in Euclid" disabled={!state?.live}>
            <ExternalLink className="size-4" />
          </Button>
        </>
      }
    >
      {/* Where this folder stands */}
      <section className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
        <span>{state?.base ? `Your folder started from version ${state.base.number}` : hasVersions ? "Not synced yet: your first push builds on the newest version" : "No versions yet"}</span>
        {state?.live && <span>Live: version {state.live.number}</span>}
        <button className="text-slate-400 hover:text-slate-600" aria-label="Refresh" onClick={refresh}>
          <RefreshCw className="size-3.5" />
        </button>
      </section>
      {state?.behind && state.latest && (
        <div className="flex items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <TriangleAlert className="size-4 shrink-0" />
          <span className="flex-1">
            <strong>Version {state.latest.number}</strong> is newer than your folder ({VIA[state.latest.createdVia] ?? state.latest.createdVia}
            {state.latest.message ? `: ${state.latest.message}` : ""}).
          </span>
          <Button onClick={() => doPull()} disabled={!!busy}>
            <ArrowDownToLine className="size-4" /> Pull and merge
          </Button>
        </div>
      )}

      {outcome?.kind === "pushed" && (
        <div className="flex items-center gap-3 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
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
              <Button onClick={() => open(`/apps/${state?.appId}/preview/${outcome.id}`)}>Try it</Button>
              <Button primary onClick={() => doPromote(outcome.number).then(() => setOutcome({ ...outcome, promoted: true }))}>
                Make live
              </Button>
            </>
          )}
        </div>
      )}
      {outcome?.kind === "pulled" && <PullSummary result={outcome.result} onOpenEditor={() => desktop.openInEditor(folder.dir)} />}
      {error && <ErrorNotice message={error.message} details={"details" in error ? error.details : undefined} onDismiss={() => setError(null)} />}

      {/* Changes and push */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
          Changes {changes.length > 0 && <span className="text-slate-400">({changes.length})</span>}
        </h2>
        {changes.length ? (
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
        ) : (
          <p className="text-slate-500">{hasVersions ? "No changes since your folder's version." : "Nothing to push yet."}</p>
        )}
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
      </section>

      {/* History */}
      {hasVersions && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Versions</h2>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {state!.deployments.map((d) => (
              <li key={d.id} className="group flex items-center gap-3 px-3 py-2">
                <span className="w-20 font-medium">Version {d.number}</span>
                <span className="w-20">
                  {d.live ? (
                    <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs text-white dark:bg-white dark:text-slate-900">Live</span>
                  ) : d.status === "ready" ? (
                    <span className="text-xs text-slate-500">Ready</span>
                  ) : d.status === "failed" ? (
                    <span className="text-xs text-red-600">Didn't build</span>
                  ) : (
                    <button className="text-xs font-medium text-amber-600 underline-offset-2 hover:underline" onClick={() => doBuild(d.number)} disabled={!!busy}>
                      Needs build · Build
                    </button>
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-400">{d.message ?? ""}</span>
                <span className="text-xs text-slate-400">
                  {VIA[d.createdVia] ?? d.createdVia} · {relativeTime(d.createdAt)}
                  {state!.base?.id === d.id && " · your folder"}
                </span>
                <span className="flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  {d.status === "ready" && (
                    <Button className="py-0.5" onClick={() => open(`/apps/${state!.appId}/preview/${d.id}`)}>
                      Try
                    </Button>
                  )}
                  {d.status === "ready" && !d.live && (
                    <Button className="py-0.5" onClick={() => doPromote(d.number)}>
                      Make live
                    </Button>
                  )}
                  {state!.base?.id !== d.id && (
                    <Button className="py-0.5" onClick={() => doPull({ number: d.number })} title="Merge this version into your folder">
                      Pull
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {conflict !== null && (
        <Dialog title="The app changed" onClose={() => setConflict(null)}>
          <p>
            <strong>Version {conflict}</strong> was saved since your folder's version {state?.base?.number}. What do you want to do?
          </p>
          <div className="space-y-2">
            <Button primary className="w-full justify-center" onClick={() => (setConflict(null), doPull())}>
              Pull and merge it into my folder
            </Button>
            <Button className="w-full justify-center" onClick={() => (setConflict(null), doPush(true))}>
              Replace it with my version
            </Button>
            <p className="text-xs text-slate-500">Replacing drops version {conflict}'s changes from the new version (it stays in the history).</p>
          </div>
        </Dialog>
      )}
    </Shell>
  );
}

function PullSummary({ result, onOpenEditor }: { result: PullResult; onOpenEditor: () => void }) {
  const clean = !result.conflicts.length;
  return (
    <div className={`space-y-1 rounded-lg px-3 py-2 ${clean ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100"}`}>
      <p>
        Your folder now starts from <strong>version {result.target.number}</strong>.
        {result.updated.length > 0 && ` Updated: ${result.updated.join(", ")}.`}
        {result.keptLocal.length > 0 && ` Kept your changes: ${result.keptLocal.join(", ")}.`}
      </p>
      {!clean && (
        <>
          <ul className="list-disc pl-5">
            {result.conflicts.map((c) => (
              <li key={c.path}>
                <span className="font-mono">{c.path}</span>: {c.reason}
              </li>
            ))}
          </ul>
          <Button onClick={onOpenEditor}>
            <Code className="size-4" /> Open in editor to resolve
          </Button>
        </>
      )}
    </div>
  );
}

function LinkFolder({ folder, onLinked, onRemoved }: { folder: Folder; onLinked: () => void; onRemoved: () => void }) {
  const [apps, setApps] = useState<App[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    desktop.apps().then((r) => (r.ok ? setApps(r.value) : setError(r.error.message)));
  }, []);
  return (
    <Shell title={folder.name} subtitle={folder.dir}>
      <p>This folder isn't linked to a Euclid app yet. Pick the app it belongs to. An empty folder gets the app's newest version.</p>
      {error && <ErrorNotice message={error} />}
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {apps?.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-3 py-2">
            <span className="flex-1 font-medium">{a.name}</span>
            <Button
              onClick={async () => {
                const r = await desktop.linkFolder(folder.dir, a.id);
                if (r.ok) onLinked();
                else setError(r.error.message);
              }}
            >
              Link
            </Button>
          </li>
        ))}
        {apps?.length === 0 && <li className="px-3 py-2 text-slate-500">You don't have any apps yet.</li>}
      </ul>
      <Button onClick={async () => (await desktop.removeFolder(folder.dir), onRemoved())}>Remove from list</Button>
    </Shell>
  );
}

function Shell({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <header className="drag flex h-14 shrink-0 items-end gap-3 border-b border-slate-200 px-5 pb-2 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold">{title}</h1>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex gap-1.5">{actions}</div>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">{children}</div>
    </div>
  );
}
