import { NAME } from "../brand";
import { Code, Download, Hammer, KeyRound, Play, RotateCcw, Rocket, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type App, type Deployment } from "../api";
import { buildDeployment } from "../build/client";
import { useTicker } from "../build/ticker";
import { downloadVersion } from "../code-transfer";
import { AgeLine, AppIcon, buttonClass, CapabilityList, Notice, Page, PrivacyLines, Spinner, subtleButtonClass, Switch } from "../components";
import { navigate } from "../router";
import { relativeTime, sourceLabel, versionKind, type VersionKind } from "../versions";
import { AppMap } from "./AppMap";
import { Activity, CopyLinks, CopyUpdate } from "./Copies";
import { DataViewer } from "./DataViewer";
import { GuestLinks } from "./GuestLinks";
import { People } from "./People";
import { Problems } from "./Problems";
import { ServerSection } from "./ServerSection";
import { WhatsInIt } from "./WhatsInIt";
import { UploadDialog } from "./UploadDialog";


/** Everything about one app for the people who manage it: versions, details, data, deletion. */
export function Manage({ appId }: { appId: string }) {
  const [app, setApp] = useState<App | null>(null);
  const [deployments, setDeployments] = useState<Deployment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState<{ id: string; step: string } | null>(null);
  const [logs, setLogs] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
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

  // An AI may be saving versions right now, and waits for this page to build them, usually from a background tab.
  useTicker(() => {
    if (!building) api.deployments(appId).then((d) => setDeployments((now) => (JSON.stringify(now) === JSON.stringify(d) ? now : (void api.app(appId).then(setApp, () => {}), d))), () => {});
  }, 5000, true);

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

  // Versions from agents arrive as source only; build the newest as soon as someone who manages the app looks.
  useEffect(() => {
    const newest = deployments?.[0];
    if (newest?.status === "source_only" && !building && !autoBuilt.current.has(newest.id)) {
      autoBuilt.current.add(newest.id);
      build(newest);
    }
  }, [deployments, building, build]);

  async function makeLive(dep: Deployment) {
    try {
      await api.promote(appId, dep.id);
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function showLog(dep: Deployment) {
    const full = await api.deployment(dep.id);
    setLogs((l) => ({ ...l, [dep.id]: full.buildLog ?? "This version was never built." }));
  }

  if (!app || !deployments) {
    return (
      <Page title="App" back="/">
        {error ? <Notice tone="error">{error}</Notice> : <Spinner />}
      </Page>
    );
  }

  const groups: { kind: VersionKind; title: string }[] = [
    { kind: "needs-build", title: "New, not built yet" },
    { kind: "draft", title: "Drafts" },
    { kind: "live", title: "Live" },
    { kind: "previous", title: "Previous versions" },
    { kind: "failed", title: "Didn't build" },
  ];

  return (
    <Page
      title={app.name}
      back="/"
      actions={
        app.liveDeploymentId && !app.takenDown && (
          <button className={buttonClass} onClick={() => navigate(`/apps/${appId}`)}>
            <Play className="size-4" /> Open
          </button>
        )
      }
    >
      <div className="space-y-10">
        {error && <Notice tone="error">{error}</Notice>}
        <CopyUpdate app={app} onTaken={() => void reload()} onError={setError} />
        {app.takenDown && (
          <Notice tone="error">
            {NAME} took this app down for breaking the <a href="/terms" className="font-medium underline">terms</a>, so nobody can open it. You can still download a copy or delete it. If you think it's a mistake, write to the address in the terms.
          </Notice>
        )}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-muted">Versions</h2>
            <div className="flex gap-1">
              <button className={subtleButtonClass} onClick={() => navigate(`/apps/${appId}/code`)}>
                <Code className="size-4" /> Edit code
              </button>
              <button className={subtleButtonClass} onClick={() => setUploading(true)}>
                <Upload className="size-4" /> Upload files
              </button>
            </div>
          </div>
          {deployments.length === 0 && (
            <Notice>No versions yet. When your AI saves one, it shows up here.</Notice>
          )}
          {groups.map(({ kind, title }) => {
            const items = deployments.filter((d) => versionKind(d, deployments) === kind);
            if (!items.length) return null;
            return (
              <div key={kind} className="space-y-2">
                <h3 className="text-xs font-medium tracking-wide text-muted uppercase">{title}</h3>
                <ul className="divide-y divide-line rounded-2xl border border-line">
                  {items.map((d) => (
                    <li key={d.id} className="space-y-2 px-4 py-3">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-medium">Version {d.number}</span>
                        <span className="flex-1 truncate text-sm text-muted">{d.message ?? ""}</span>
                        <span className="text-xs text-muted">
                          {sourceLabel(d.createdVia)} · {relativeTime(d.createdAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(kind === "draft" || kind === "previous") && (
                          <button className={subtleButtonClass} onClick={() => navigate(`/apps/${appId}/preview/${d.id}`)}>
                            <Play className="size-4" /> Try it
                          </button>
                        )}
                        {kind === "draft" && (
                          <button className={buttonClass} onClick={() => makeLive(d)}>
                            <Rocket className="size-4" /> Use this version
                          </button>
                        )}
                        {kind === "previous" && (
                          <button className={subtleButtonClass} onClick={() => makeLive(d)}>
                            <RotateCcw className="size-4" /> Go back to this version
                          </button>
                        )}
                        {kind === "needs-build" && (
                          <button className={buttonClass} disabled={!!building} onClick={() => build(d)}>
                            <Hammer className="size-4" /> {building?.id === d.id ? `${building.step}…` : "Build it"}
                          </button>
                        )}
                        <button className={subtleButtonClass} aria-label={`Download version ${d.number}`} onClick={() => downloadVersion(app, d).catch((e: Error) => setError(e.message))}>
                          <Download className="size-4" />
                        </button>
                        {kind === "failed" && !logs[d.id] && (
                          <button className={subtleButtonClass} onClick={() => showLog(d)}>
                            What went wrong?
                          </button>
                        )}
                      </div>
                      {logs[d.id] && (
                        <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs whitespace-pre-wrap text-slate-100">{logs[d.id]}</pre>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>

        {uploading && (
          <UploadDialog
            app={app}
            newest={deployments[0]}
            onClose={() => setUploading(false)}
            onSaved={() => {
              setUploading(false);
              reload();
            }}
          />
        )}

        <AppMap app={app} deployments={deployments} />

        <Problems app={app} />

        <ServerSection app={app} deployments={deployments} onError={setError} />

        <People app={app} onError={setError} />

        <CopyLinks app={app} onError={setError} />

        <GuestLinks app={app} deployments={deployments} onError={setError} />

        <Details app={app} onSaved={setApp} onError={setError} />

        <Connections app={app} newest={deployments.find((d) => d.manifest) ?? null} onError={setError} />

        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted">Data</h2>
          <p className="text-sm text-muted">
            Download the code of the live version and the data you can see in the app, as one file. Everyone in the app can download what they added themselves.
          </p>
          <a href={api.exportUrl(appId)} download className={subtleButtonClass}>
            <Download className="size-4" /> Download data
          </a>
          <DataViewer app={app} declared={deployments.find((d) => d.manifest)?.manifest?.collections} />
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted">What the people who run it did</h2>
          <p className="text-sm text-muted">Everyone in the app can see this.</p>
          <Activity key={app.liveDeploymentId} appId={app.id} />
        </section>

        <DangerZone app={app} onError={setError} />

        <details className="text-xs text-muted">
          <summary className="cursor-pointer">Developer details</summary>
          <dl className="mt-2 space-y-1">
            <div>App ID: <code>{app.id}</code></div>
            <div>
              Link a folder to this app: <code>lineform link {app.slug}</code>
            </div>
          </dl>
        </details>
      </div>
    </Page>
  );
}

function Details({ app, onSaved, onError }: { app: App; onSaved: (a: App) => void; onError: (m: string) => void }) {
  const [name, setName] = useState(app.name);
  const [saved, setSaved] = useState(false);
  const dirty = name.trim() !== app.name && name.trim() !== "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      onSaved(await api.updateApp(app.id, { name: name.trim() }));
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch (err) {
      onError((err as Error).message);
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium text-muted">Details</h2>
      <form onSubmit={save} className="flex flex-wrap items-end gap-4">
        <AppIcon app={app} size={56} />
        <label className="min-w-40 flex-1 space-y-1">
          <span className="text-xs text-muted">Name</span>
          <input value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-line bg-transparent px-3 py-2" />
        </label>
        <button className={buttonClass} disabled={!dirty}>
          {saved ? "Saved" : "Save"}
        </button>
      </form>
      <label className="flex items-center gap-3 rounded-2xl bg-tile px-4 py-3 ring-1 ring-line">
        <span className="flex-1 text-sm">
          <span className="font-semibold">Show on people's profiles</span>
          <span className="block text-muted">{app.onProfiles ? "People who use it can show it to their friends." : `Nobody's profile shows ${app.name}, including yours.`}</span>
        </span>
        <Switch checked={app.onProfiles} label="Show on people's profiles" onChange={(on) => api.updateApp(app.id, { onProfiles: on }).then(onSaved, (err: Error) => onError(err.message))} />
      </label>
      <div className="space-y-1 rounded-2xl bg-tile px-4 py-3 ring-1 ring-line">
        <p className="text-sm font-semibold">Age rating</p>
        <AgeLine app={app} />
        {app.raised && <p className="text-sm text-muted">If that's wrong, write to us at the address on the <a href="/terms" className="underline">Terms page</a>.</p>}
        {app.content && (
          <details open={app.ageRating === null} className="pt-1">
            <summary className="cursor-pointer text-sm font-medium">What's in this app?</summary>
            <div className="mt-2"><WhatsInIt app={app} onSaved={onSaved} onError={onError} /></div>
          </details>
        )}
      </div>
      {app.privacy && <PrivacyLines lines={app.privacy.lines} title="What people are told before they join" />}
      <p className="text-xs text-muted">Design the icon in the {NAME} app on your iPhone: tap the app's icon in the library.</p>
    </section>
  );
}

const inputClass = "w-full rounded-xl border border-line bg-transparent px-3 py-2 ";

/**
 * What the app connects to (ADR-025), the keys its services need, and which other apps may read its exported data.
 * Keys and exports follow the newest version, so they can be set up before it goes live.
 */
function Connections({ app, newest, onError }: { app: App; newest: Deployment | null; onError: (m: string) => void }) {
  const manifest = newest?.manifest;
  const services = Object.entries(manifest?.services ?? {});
  const exported = Object.keys(manifest?.exports ?? {});
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [grants, setGrants] = useState<{ appId: string; name: string }[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [grantInput, setGrantInput] = useState("");

  const load = useCallback(async () => {
    try {
      const [s, g, lib] = await Promise.all([api.secrets(app.id), api.grants(app.id), api.apps()]);
      setKeys(Object.fromEntries(s.keys.map((k) => [k.service, k.updatedAt])));
      setGrants(g.grants);
      setNames(Object.fromEntries([...lib.owned, ...lib.shared].map((a) => [a.id, a.name])));
    } catch (e) {
      onError((e as Error).message);
    }
  }, [app.id, onError]);

  useEffect(() => {
    load();
  }, [load]);

  const act = (fn: () => Promise<unknown>) => fn().then(load, (e: Error) => onError(e.message));

  async function saveKey(service: string) {
    await act(() => api.setSecret(app.id, service, value));
    setEditing(null);
    setValue("");
  }

  async function allow(e: React.FormEvent) {
    e.preventDefault();
    // Accepts an app link (…/apps/<id>…) or a bare id.
    const id = grantInput.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
    if (!id) return onError("Paste the other app's link or its app ID");
    await act(() => api.addGrant(app.id, id.toLowerCase()));
    setGrantInput("");
  }

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium text-muted">Connections</h2>
      <div className="space-y-1">
        <p className="text-xs text-muted">What people see in the live version's info</p>
        <CapabilityList capabilities={app.capabilities} appName={(id) => names[id]} />
      </div>

      {services.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-medium tracking-wide text-muted uppercase">Keys</h3>
          <p className="text-sm text-muted">
            Calls to these services go through {NAME}, which adds your key. It never reaches anyone's device, and nobody can read it back,
            including you.
          </p>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {services.map(([name, s]) => (
              <li key={name} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound className="size-4 text-muted" />
                  <span className="font-medium">{name}</span>
                  <span className="flex-1 truncate text-sm text-muted">{new URL(s.url).hostname}</span>
                  {!s.key ? (
                    <span className="text-xs text-muted">No key needed</span>
                  ) : keys[name] ? (
                    <>
                      <span className="text-xs text-emerald-700 dark:text-emerald-400">Key added</span>
                      <button className={subtleButtonClass} onClick={() => setEditing(name)}>Replace</button>
                      <button className={subtleButtonClass} aria-label={`Remove ${name} key`} onClick={() => act(() => api.removeSecret(app.id, name))}>
                        <X className="size-4" />
                      </button>
                    </>
                  ) : (
                    <button className={buttonClass} onClick={() => setEditing(name)}>Add key</button>
                  )}
                </div>
                {editing === name && (
                  <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), saveKey(name))}>
                    <input type="password" autoComplete="off" autoFocus placeholder={`${name} key`} value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} />
                    <button className={buttonClass} disabled={!value.trim()}>Save</button>
                    <button type="button" className={subtleButtonClass} onClick={() => (setEditing(null), setValue(""))}>Cancel</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {exported.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-medium tracking-wide text-muted uppercase">Other apps reading your data</h3>
          <p className="text-sm text-muted">
            This app shares <strong>{exported.join(", ")}</strong> with other apps, read-only. Your own apps can read it already; allow
            someone else's app by pasting its link.
          </p>
          {grants.length > 0 && (
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {grants.map((g) => (
                <li key={g.appId} className="flex items-center gap-2 px-4 py-2">
                  <span className="flex-1 truncate">{g.name}</span>
                  <button className={subtleButtonClass} onClick={() => act(() => api.removeGrant(app.id, g.appId))}>Stop sharing</button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={allow} className="flex gap-2">
            <input placeholder="Link to the other app" value={grantInput} onChange={(e) => setGrantInput(e.target.value)} className={inputClass} />
            <button className={buttonClass} disabled={!grantInput.trim()}>Allow</button>
          </form>
        </div>
      )}
    </section>
  );
}

function DangerZone({ app, onError }: { app: App; onError: (m: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  if (app.role !== "owner") return null;

  async function remove() {
    try {
      await api.deleteApp(app.id);
      navigate("/", { replace: true });
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-muted">Delete</h2>
      {!confirming ? (
        <button className={`${subtleButtonClass} text-red-700 dark:text-red-400`} onClick={() => setConfirming(true)}>
          <Trash2 className="size-4" /> Delete this app
        </button>
      ) : (
        <div className="space-y-3 rounded-2xl border border-red-200 p-4 dark:border-red-900">
          <p className="text-sm">
            This deletes <strong>{app.name}</strong>, every version and all of its data, for everyone. Download your data first if
            you might want it, and tell others in it to do the same. Type the app's name to confirm.
          </p>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} className="w-full rounded-xl border border-line bg-transparent px-3 py-2" />
          <div className="flex gap-2">
            <button className="rounded-xl bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50" disabled={typed !== app.name} onClick={remove}>
              Delete forever
            </button>
            <button className={subtleButtonClass} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
