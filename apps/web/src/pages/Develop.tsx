import { Hammer, Play, Rocket } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type App, type Deployment } from "../api";
import { buildDeployment } from "../build/client";
import { buttonClass, Notice, Page, Spinner, subtleButtonClass } from "../components";
import { navigate } from "../router";

const STATUS: Record<Deployment["status"], { label: string; className: string }> = {
  ready: { label: "Ready", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  source_only: { label: "Needs build", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  failed: { label: "Build failed", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

export function Develop({ appId }: { appId: string }) {
  const [app, setApp] = useState<App | null>(null);
  const [deployments, setDeployments] = useState<Deployment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState<{ id: string; step: string } | null>(null);
  const [logs, setLogs] = useState<Record<string, string>>({});
  const autoBuilt = useRef(new Set<string>());

  const reload = useCallback(async () => {
    try {
      const [a, d] = await Promise.all([api.app(appId), api.deployments(appId)]);
      setApp(a);
      setDeployments(d);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [appId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const build = useCallback(
    async (dep: Deployment) => {
      setBuilding({ id: dep.id, step: "Starting" });
      try {
        const result = await buildDeployment(dep.id, (step) => setBuilding({ id: dep.id, step }));
        if (!result.ok) setLogs((l) => ({ ...l, [dep.id]: result.errors.join("\n") }));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBuilding(null);
        reload();
      }
    },
    [reload],
  );

  // Deployments from agents arrive as source only; build the newest one as soon as an admin opens Develop.
  useEffect(() => {
    const newest = deployments?.[0];
    if (newest?.status === "source_only" && !building && !autoBuilt.current.has(newest.id)) {
      autoBuilt.current.add(newest.id);
      build(newest);
    }
  }, [deployments, building, build]);

  async function showLog(dep: Deployment) {
    const full = await api.deployment(dep.id);
    setLogs((l) => ({ ...l, [dep.id]: full.buildLog ?? "(no log)" }));
  }

  async function promote(dep: Deployment) {
    try {
      await api.promote(appId, dep.id);
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Page
      title={app ? `${app.name} · Develop` : "Develop"}
      back="/"
      actions={
        app?.liveDeploymentId && (
          <button className={subtleButtonClass} onClick={() => navigate(`/apps/${appId}`)}>
            <Play className="size-4" /> Open
          </button>
        )
      }
    >
      {error && (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {!deployments && !error && <Spinner />}
      {deployments?.length === 0 && (
        <Notice>
          No deployments yet. From the app's folder, run <code>euclid deploy</code>.
        </Notice>
      )}
      {deployments && deployments.length > 0 && (
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {deployments.map((d) => (
            <li key={d.id} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold">#{d.number}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[d.status].className}`}>{STATUS[d.status].label}</span>
                {d.live && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-xs font-medium text-white dark:bg-white dark:text-slate-900">Live</span>}
                <span className="flex-1 truncate text-sm text-slate-600 dark:text-slate-400">{d.message ?? ""}</span>
                <span className="text-xs text-slate-400">
                  {d.createdVia} · {new Date(d.createdAt).toLocaleString()}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {d.status === "ready" && (
                  <button className={subtleButtonClass} onClick={() => navigate(`/apps/${appId}/preview/${d.id}`)}>
                    <Play className="size-4" /> Preview
                  </button>
                )}
                {d.status === "ready" && !d.live && (
                  <button className={buttonClass} onClick={() => promote(d)}>
                    <Rocket className="size-4" /> Make live
                  </button>
                )}
                {d.status === "source_only" && (
                  <button className={buttonClass} disabled={!!building} onClick={() => build(d)}>
                    <Hammer className="size-4" /> {building?.id === d.id ? `${building.step}…` : "Build"}
                  </button>
                )}
                {d.status === "failed" && !logs[d.id] && (
                  <button className={subtleButtonClass} onClick={() => showLog(d)}>
                    Show build log
                  </button>
                )}
              </div>
              {logs[d.id] && (
                <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs whitespace-pre-wrap text-slate-100">{logs[d.id]}</pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
