import { LogOut, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Account, AppStatus, LibraryApp, UpdateReady } from "../shared";
import { desktop } from "./api";
import { AppView } from "./AppView";
import { Button, Dialog, ErrorNotice, Field } from "./components";

export function App() {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [start, setStart] = useState<{ server: string; installed: boolean } | null>(null);

  useEffect(() => {
    desktop.start().then((r) => r.ok && setStart(r.value));
    desktop.account().then((r) => (r.ok ? setAccount(r.value) : (setAccount(null), setError(r.error.message))));
  }, []);

  if (account === undefined || !start) return null;
  if (!account) return <SignIn {...start} initialError={error} onSignedIn={setAccount} />;
  return <Main account={account} onSignedOut={() => setAccount(null)} />;
}

function SignIn({ server, installed, initialError, onSignedIn }: { server: string; installed: boolean; initialError: string | null; onSignedIn: (a: Account) => void }) {
  const [email, setEmail] = useState("");
  const [apiUrl, setApiUrl] = useState(server);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<{ dev: boolean; google: boolean } | null | undefined>(undefined); // null: no answer
  useEffect(() => {
    const timer = setTimeout(() => desktop.signInMethods(apiUrl).then((r) => setMethods(r.ok ? r.value : null)), 300);
    return () => clearTimeout(timer);
  }, [apiUrl]);
  async function google() {
    setBusy(true);
    setError(null);
    const r = await desktop.signInWithGoogle(apiUrl);
    setBusy(false);
    if (r.ok) onSignedIn(r.value);
    else setError(r.error.message);
  }
  return (
    <div className="drag grid h-full place-items-center">
      <form
        className="no-drag w-80 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await desktop.signIn(email, apiUrl);
          setBusy(false);
          if (r.ok) onSignedIn(r.value);
          else setError(r.error.message);
        }}
      >
        <div className="text-center">
          <h1 className="text-2xl font-semibold">Lineform</h1>
          <p className="text-slate-500">Your apps, synced to folders on this Mac.</p>
        </div>
        {!installed && (
          <Field label="Server">
            <input required value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
          </Field>
        )}
        {methods?.google && (
          <Button primary type="button" className="w-full justify-center" disabled={busy} onClick={google}>
            {busy ? "Finish signing in in your browser…" : "Continue with Google"}
          </Button>
        )}
        {(methods?.dev ?? !installed) && (
          <>
            <Field label="Email">
              <input required type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Button primary={!methods?.google} className="w-full justify-center" disabled={busy}>
              Sign in
            </Button>
            <p className="text-center text-xs text-slate-400">Development sign-in for a local server. Shares the CLI's sign-in.</p>
          </>
        )}
        {installed && methods === null && (
          <div className="space-y-3 text-center">
            <p className="text-slate-500">Lineform can't be reached. Check your connection.</p>
            <Button type="button" className="w-full justify-center" onClick={() => location.reload()}>
              Try again
            </Button>
          </div>
        )}
        {error && methods !== null && <ErrorNotice message={error} />}
      </form>
    </div>
  );
}

const REFRESH_MS = 30_000;

function Main({ account, onSignedOut }: { account: Account; onSignedOut: () => void }) {
  const [apps, setApps] = useState<LibraryApp[] | null>(null);
  const [statuses, setStatuses] = useState<Record<string, AppStatus>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [update, setUpdate] = useState<UpdateReady | null>(null);
  useEffect(() => {
    desktop.start().then((r) => r.ok && setUpdate(r.value.update));
    return desktop.onUpdateReady(setUpdate);
  }, []);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(async (appId: string) => {
    const r = await desktop.status(appId);
    if (r.ok) setStatuses((s) => ({ ...s, [appId]: r.value }));
  }, []);

  const reload = useCallback(
    async (select?: string) => {
      const r = await desktop.library();
      if (!r.ok) return setError(r.error.message);
      setApps(r.value);
      setSelected((s) => select ?? (s && r.value.some((a) => a.id === s) ? s : (r.value[0]?.id ?? null)));
      for (const a of r.value) if (a.dir && !a.missing) refreshStatus(a.id);
    },
    [refreshStatus],
  );

  // Stay in sync: on file changes (from the watcher), on window focus, and every 30 seconds.
  useEffect(() => {
    reload();
    const off = desktop.onFolderChanged(refreshStatus);
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    const timer = setInterval(() => reload(), REFRESH_MS);
    return () => {
      off();
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [reload, refreshStatus]);

  const current = apps?.find((a) => a.id === selected) ?? null;
  const onMac = apps?.filter((a) => a.dir) ?? [];
  const elsewhere = apps?.filter((a) => !a.dir) ?? [];

  return (
    <div className="flex h-full">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
        <div className="drag h-11 shrink-0" />
        <div className="flex items-center justify-between px-3 pb-1">
          <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Your apps</span>
          <button aria-label="New app" title="New app" onClick={() => setNaming(true)} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800">
            <Plus className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-2">
          {apps && !apps.length && <p className="px-2 py-4 text-slate-500">No apps yet. Use + to make one.</p>}
          {onMac.length > 0 && <SidebarGroup title="On this Mac" apps={onMac} statuses={statuses} selected={selected} onSelect={setSelected} />}
          {elsewhere.length > 0 && <SidebarGroup title="Not on this Mac" apps={elsewhere} statuses={statuses} selected={selected} onSelect={setSelected} />}
        </div>
        {update && (
          <div className="border-t border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800">
            <p className="mb-2">{update.reinstall ? "A new version of Lineform needs to be installed." : "A new version of Lineform is ready."}</p>
            <Button className="w-full justify-center" onClick={() => desktop.restart()}>
              {update.reinstall ? "Get it from the website" : "Restart to update"}
            </Button>
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-slate-800">
          <span className="flex-1 truncate">{account.email}</span>
          <button
            aria-label="Sign out"
            title="Sign out"
            onClick={async () => {
              await desktop.signOut();
              onSignedOut();
            }}
          >
            <LogOut className="size-3.5" />
          </button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        {error && (
          <div className="p-4">
            <ErrorNotice message={error} onDismiss={() => setError(null)} />
          </div>
        )}
        {current ? (
          <AppView
            key={current.id}
            app={current}
            account={account}
            status={statuses[current.id] ?? null}
            onRefresh={() => refreshStatus(current.id)}
            onLibraryChanged={() => reload(current.id)}
          />
        ) : (
          <div className="drag grid flex-1 place-items-center text-slate-500">{apps ? "Make an app with +" : ""}</div>
        )}
      </main>

      {naming && (
        <NewAppDialog
          onClose={() => setNaming(false)}
          onCreated={(appId) => {
            setNaming(false);
            reload(appId);
          }}
        />
      )}
    </div>
  );
}

function SidebarGroup(props: {
  title: string;
  apps: LibraryApp[];
  statuses: Record<string, AppStatus>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="mt-2">
      <div className="px-2 py-1 text-[11px] font-medium text-slate-400">{props.title}</div>
      <ul>
        {props.apps.map((a) => {
          const s = props.statuses[a.id];
          const note = !a.dir
            ? "Not downloaded"
            : a.missing
              ? "Folder missing"
              : !s
                ? "…"
                : s.changes.length && s.behind
                  ? "Changed here and elsewhere"
                  : s.changes.length
                    ? `${s.changes.length} change${s.changes.length === 1 ? "" : "s"} to push`
                    : s.behind
                      ? `Version ${s.latest?.number} available`
                      : "Up to date";
          const attention = !!a.dir && (a.missing || !!s?.changes.length || !!s?.behind);
          return (
            <li key={a.id}>
              <button
                onClick={() => props.onSelect(a.id)}
                className={`w-full rounded-lg px-2 py-1.5 text-left ${props.selected === a.id ? "bg-sky-100 dark:bg-sky-900/50" : "hover:bg-slate-200/60 dark:hover:bg-slate-800"}`}
              >
                <div className="truncate font-medium">{a.name}</div>
                <div className={`truncate text-xs ${attention ? "text-amber-600 dark:text-amber-400" : "text-slate-500"}`}>{note}</div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NewAppDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (appId: string) => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title="New app" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await desktop.createApp(name.trim());
          if (!r.ok) setError(r.error.message);
          else if (r.value) onCreated(r.value);
        }}
      >
        <Field label="Name">
          <input required autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <p className="text-slate-500">Next you'll choose where its folder goes. It starts from the Lineform template.</p>
        {error && <ErrorNotice message={error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button primary>Create</Button>
        </div>
      </form>
    </Dialog>
  );
}
