import { Check, Copy, KeyRound, Play, RefreshCw, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type App, type Deployment, type ServerCall } from "../api";
import { buttonClass, Notice, subtleButtonClass } from "../components";
import { NAME } from "../brand";
import { relativeTime } from "../versions";

const inputClass = "w-full rounded-xl border border-line bg-transparent px-3 py-2 ";
const heading = "text-xs font-medium tracking-wide text-muted uppercase";
const KINDS = { request: "From the app", hook: "Webhook", schedule: "Job" } as const;

/** The app's own server (ADR-044): secrets, webhooks, scheduled jobs, and what it printed. Only for apps that have one. */
export function ServerSection({ app, deployments, onError }: { app: App; deployments: Deployment[]; onError: (m: string) => void }) {
  const newest = deployments.find((d) => d.manifest) ?? null;
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.server>> | null>(null);
  const [calls, setCalls] = useState<ServerCall[]>([]);
  const [env, setEnv] = useState<"prod" | "preview">("prod");
  const [open, setOpen] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [i, c] = await Promise.all([api.server(app.id), api.serverCalls(app.id, env)]);
      setInfo(i);
      setCalls(c.calls);
    } catch (e) {
      onError((e as Error).message);
    }
  }, [app.id, env, onError]);
  useEffect(() => void load(), [load, app.liveDeploymentId]);

  const secrets = newest?.manifest?.secrets ?? [];
  const jobs = Object.keys(newest?.manifest?.schedules ?? {});
  if (!info || (!info.live && !secrets.length && !jobs.length && !calls.length && env === "prod")) return null;

  // The live version's job if it has it, else the newest version's, on test data.
  async function run(name: string) {
    setRunning(name);
    const isLive = info!.schedules.some((s) => s.name === name);
    try {
      const r = await api.runSchedule(app.id, name, isLive ? undefined : newest!.id);
      if (!r.ok) onError(`${name}: ${r.error}`);
      if (env === (isLive ? "prod" : "preview")) await load();
      else setEnv(isLive ? "prod" : "preview");
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setRunning(null);
    }
  }

  return (
    <section className="space-y-5">
      <h2 className="text-sm font-medium text-muted">Server</h2>

      {secrets.length > 0 && <Secrets app={app} names={secrets} onError={onError} />}

      {info.live && (
        <div className="space-y-2">
          <h3 className={heading}>Webhooks</h3>
          <p className="text-sm text-muted">Other services can send things to this address, if the app's server listens for them. Add the path the app uses at the end.</p>
          <div className="flex gap-2">
            <code className="min-w-0 flex-1 truncate rounded-xl border border-line px-3 py-2 text-sm select-all">{info.hooks}/</code>
            <button
              className={subtleButtonClass}
              onClick={() => navigator.clipboard.writeText(`${info.hooks}/`).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)), () => onError("Couldn't copy the address"))}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      {jobs.length > 0 && (
        <div className="space-y-2">
          <h3 className={heading}>Scheduled jobs</h3>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {jobs.map((name) => {
              const live = info.schedules.find((s) => s.name === name);
              return (
                <li key={name} className="flex flex-wrap items-center gap-2 px-4 py-3">
                  <span className="font-medium">{name}</span>
                  <span className="min-w-0 flex-1 text-sm text-muted">
                    {live ? `Next: ${new Date(live.nextAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "Starts when its version is live"}
                  </span>
                  <button className={subtleButtonClass} disabled={!!running} onClick={() => run(name)}>
                    <Play className="size-4" /> {running === name ? "Running…" : live ? "Run now" : "Try with test data"}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <h3 className={`${heading} flex-1`}>Log</h3>
          <select aria-label="Which data" value={env} onChange={(e) => setEnv(e.target.value as "prod" | "preview")} className="rounded-lg border border-line bg-transparent px-2 py-1 text-sm">
            <option value="prod">Live</option>
            <option value="preview">Drafts and previews</option>
          </select>
          <button className={subtleButtonClass} aria-label="Refresh the log" onClick={load}>
            <RefreshCw className="size-4" />
          </button>
        </div>
        {calls.length === 0 ? (
          <Notice>Nothing yet. Webhooks, jobs and errors show up here, and anything the server prints with console.log.</Notice>
        ) : (
          <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto rounded-2xl border border-line">
            {calls.map((c) => (
              <li key={c.id}>
                <button className="flex w-full items-start gap-3 px-4 py-2.5 text-left" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                  {c.error ? <TriangleAlert className="mt-1 size-4 shrink-0 text-amber-500" /> : <span className="size-4 shrink-0" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    <span className="block truncate text-xs text-muted">{c.error ?? c.lines[0]?.text ?? `${KINDS[c.kind]}, no output`}</span>
                  </span>
                  <span className="text-right text-xs text-muted">
                    {relativeTime(c.at)}
                    <span className="block">{c.version ? `Version ${c.version}` : "Preview"}</span>
                  </span>
                </button>
                {open === c.id && (
                  <div className="space-y-2 px-4 pb-3 pl-11">
                    <p className="text-xs text-muted">{KINDS[c.kind]}. {c.status ? `Answered ${c.status}` : "Didn't answer"} in {c.ms} ms.</p>
                    {(c.lines.length > 0 || c.error) && (
                      <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs whitespace-pre-wrap text-slate-100">
                        {c.lines.length ? c.lines.map((l) => (l.level === "log" ? l.text : `[${l.level}] ${l.text}`)).join("\n") : c.error}
                      </pre>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Secrets({ app, names, onError }: { app: App; names: string[]; onError: (m: string) => void }) {
  const [set, setSet] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const load = useCallback(() => api.secrets(app.id).then((r) => setSet(new Set(r.keys.map((k) => k.service))), (e: Error) => onError(e.message)), [app.id, onError]);
  useEffect(() => void load(), [load]);
  const close = () => (setEditing(null), setValue(""));

  return (
    <div className="space-y-2">
      <h3 className={heading}>Secrets</h3>
      <p className="text-sm text-muted">Values only the app's server can read. {NAME} never shows them again, so keep your own copy.</p>
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {names.map((name) => (
          <li key={name} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <KeyRound className="size-4 text-muted" />
              <span className="flex-1 font-medium">{name}</span>
              {set.has(`secret:${name}`) ? (
                <>
                  <span className="text-xs text-emerald-700 dark:text-emerald-400">Added</span>
                  <button className={subtleButtonClass} onClick={() => setEditing(name)}>Replace</button>
                  <button className={subtleButtonClass} aria-label={`Remove ${name}`} onClick={() => api.removeSecret(app.id, `secret:${name}`).then(load, (e: Error) => onError(e.message))}>
                    <X className="size-4" />
                  </button>
                </>
              ) : (
                <button className={buttonClass} onClick={() => setEditing(name)}>Add value</button>
              )}
            </div>
            {editing === name && (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  api.setSecret(app.id, `secret:${name}`, value).then(() => (close(), load()), (err: Error) => onError(err.message));
                }}
              >
                <input type="password" autoComplete="off" autoFocus aria-label={`Value for ${name}`} value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} />
                <button className={buttonClass} disabled={!value.trim()}>Save</button>
                <button type="button" className={subtleButtonClass} onClick={close}>Cancel</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
