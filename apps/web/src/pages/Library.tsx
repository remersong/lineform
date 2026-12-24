import { CircleUser, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { api, isAdmin, type App } from "../api";
import { AppIcon, Notice, Page, Spinner } from "../components";
import { Link } from "../router";
import { lastOpened, pendingVersion } from "../versions";

export function Library() {
  const [apps, setApps] = useState<{ owned: App[]; shared: App[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.apps().then(setApps, (e: Error) => setError(e.message));
  }, []);

  return (
    <Page
      title="Euclid"
      actions={
        <Link to="/account" aria-label="Account" className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
          <CircleUser className="size-6" />
        </Link>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
      {!apps && !error && <Spinner />}
      {apps && (
        <div className="space-y-10">
          <Section title="Your apps" apps={apps.owned} empty={<EmptyLibrary />} />
          {apps.shared.length > 0 && <Section title="Shared with you" apps={apps.shared} />}
        </div>
      )}
    </Page>
  );
}

function Section({ title, apps, empty }: { title: string; apps: App[]; empty?: React.ReactNode }) {
  // Most recently opened first (per browser), then newest.
  const opened = lastOpened();
  const sorted = [...apps].sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0));
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium text-slate-500">{title}</h2>
      {apps.length === 0 ? (
        empty
      ) : (
        <ul className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5">
          {sorted.map((app) => (
            <li key={app.id} className="group relative">
              <Link to={`/apps/${app.id}`} className="flex flex-col items-center gap-2 rounded-2xl p-2 hover:bg-slate-100 dark:hover:bg-slate-900">
                <AppIcon app={app} />
                <span className="w-full truncate text-center text-sm">{app.name}</span>
                {isAdmin(app.role) && pendingVersion(app) ? (
                  <span className="-mt-1.5 text-xs font-medium text-sky-600 dark:text-sky-400">New version</span>
                ) : (
                  !app.liveDeploymentId && <span className="-mt-1.5 text-xs text-slate-400">Not live yet</span>
                )}
              </Link>
              {isAdmin(app.role) && (
                <Link
                  to={`/apps/${app.id}/manage`}
                  aria-label={`${app.name} settings`}
                  className="absolute top-1 right-1 rounded-full bg-white p-1.5 text-slate-500 opacity-0 shadow transition group-hover:opacity-100 focus:opacity-100 dark:bg-slate-800"
                >
                  <Settings className="size-3.5" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EmptyLibrary() {
  return (
    <Notice>
      <p className="font-medium">No apps yet.</p>
      <p className="mt-1">
        Create one from a terminal with <code className="rounded bg-slate-200 px-1 dark:bg-slate-800">euclid create "My App"</code>, or ask
        Claude to build one.
      </p>
    </Notice>
  );
}
