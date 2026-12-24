import { FolderOpen, FolderPlus, LogOut, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { Account, Folder } from "../shared";
import { desktop } from "./api";
import { Button, Dialog, ErrorNotice, Field } from "./components";
import { FolderView } from "./FolderView";

export function App() {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    desktop.account().then((r) => (r.ok ? setAccount(r.value) : (setAccount(null), setError(r.error.message))));
  }, []);

  if (account === undefined) return null;
  if (!account) return <SignIn initialError={error} onSignedIn={setAccount} />;
  return <Main account={account} onSignedOut={() => setAccount(null)} />;
}

function SignIn({ initialError, onSignedIn }: { initialError: string | null; onSignedIn: (a: Account) => void }) {
  const [email, setEmail] = useState("");
  const [apiUrl, setApiUrl] = useState("http://localhost:8787");
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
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
          <h1 className="text-2xl font-semibold">Euclid</h1>
          <p className="text-slate-500">Manage your apps from folders on this Mac.</p>
        </div>
        <Field label="Email">
          <input required type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Server">
          <input required value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
        </Field>
        <Button primary className="w-full justify-center" disabled={busy}>
          Sign in
        </Button>
        <p className="text-center text-xs text-slate-400">Development sign-in for a local server. Shares the CLI's sign-in.</p>
        {error && <ErrorNotice message={error} />}
      </form>
    </div>
  );
}

function Main({ account, onSignedOut }: { account: Account; onSignedOut: () => void }) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (select?: string) => {
    const r = await desktop.folders();
    if (!r.ok) return setError(r.error.message);
    setFolders(r.value);
    setSelected((s) => select ?? (s && r.value.some((f) => f.dir === s) ? s : (r.value[0]?.dir ?? null)));
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  async function addExisting() {
    setMenu(false);
    const r = await desktop.addFolder();
    if (!r.ok) setError(r.error.message);
    else if (r.value) reload(r.value.dir);
  }

  const current = folders.find((f) => f.dir === selected) ?? null;

  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
        <div className="drag h-11 shrink-0" />
        <div className="flex items-center justify-between px-3 pb-2">
          <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Apps on this Mac</span>
          <div className="relative">
            <button aria-label="Add" onClick={() => setMenu((m) => !m)} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800">
              <Plus className="size-4" />
            </button>
            {menu && (
              <div className="absolute right-0 z-10 mt-1 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => (setMenu(false), setNaming(true))}>
                  <FolderPlus className="size-4" /> New app…
                </button>
                <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={addExisting}>
                  <FolderOpen className="size-4" /> Add existing folder…
                </button>
              </div>
            )}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto px-2">
          {folders.map((f) => (
            <li key={f.dir}>
              <button
                onClick={() => setSelected(f.dir)}
                className={`w-full rounded-lg px-2 py-1.5 text-left ${selected === f.dir ? "bg-sky-100 dark:bg-sky-900/50" : "hover:bg-slate-200/60 dark:hover:bg-slate-800"}`}
              >
                <div className="truncate font-medium">{f.name}</div>
                <div className="truncate text-xs text-slate-500">{f.missing ? "Folder not found" : f.appId ? f.dir.replace(/^\/Users\/[^/]+/, "~") : "Not linked"}</div>
              </button>
            </li>
          ))}
          {!folders.length && <li className="px-2 py-4 text-slate-500">No app folders yet. Use + to make a new app or add a folder.</li>}
        </ul>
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
          <FolderView key={current.dir} folder={current} onChanged={() => reload(current.dir)} onRemoved={() => reload()} />
        ) : (
          <div className="drag grid flex-1 place-items-center text-slate-500">Add an app folder to get started.</div>
        )}
      </main>

      {naming && (
        <NewAppDialog
          onClose={() => setNaming(false)}
          onCreated={(dir) => {
            setNaming(false);
            reload(dir);
          }}
        />
      )}
    </div>
  );
}

function NewAppDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (dir: string) => void }) {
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
          else if (r.value) onCreated(r.value.dir);
        }}
      >
        <Field label="Name">
          <input required autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <p className="text-slate-500">Next you'll choose where its folder goes. It starts from the Euclid template.</p>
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
