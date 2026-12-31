import { Copy, CopyPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type App, type Did } from "../api";
import { buttonClass, Notice, subtleButtonClass } from "../components";
import { relativeTime } from "../versions";

/** Links that give someone their own copy (ADR-053): the way to make an app for someone without being in it. */
export function CopyLinks({ app, onError }: { app: App; onError: (m: string) => void }) {
  const [links, setLinks] = useState<{ id: string; createdAt: string; expiresAt: string }[]>([]);
  const [url, setUrl] = useState<string | null>(null);
  const load = useCallback(() => api.copyLinks(app.id).then((r) => setLinks(r.links), (e: Error) => onError(e.message)), [app.id, onError]);
  useEffect(() => void load(), [load]);
  const make = () =>
    api.createCopyLink(app.id).then(async (l) => {
      setUrl(l.url);
      await navigator.clipboard?.writeText(l.url).catch(() => {});
      return load();
    }, (e: Error) => onError(e.message));
  if (!app.liveDeploymentId || app.takenDown) return null;
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-muted">Give someone their own copy</h2>
      <p className="text-sm text-muted">
        For an app you made for someone else. They get the app without anything you added, and it's theirs: you aren't in it, you can't see what they add, and we don't tell you who took one. New versions you make are offered to them, and they decide.
      </p>
      <button className={subtleButtonClass} onClick={make}><CopyPlus className="size-4" /> Create a link</button>
      {url && (
        <div className="flex items-center gap-2 rounded-xl bg-tile p-2 text-sm">
          <code className="min-w-0 flex-1 truncate">{url}</code>
          <button className={subtleButtonClass} onClick={() => navigator.clipboard?.writeText(url)}><Copy className="size-4" /> Copy</button>
        </div>
      )}
      {links.length > 0 && (
        <ul className="space-y-1 text-sm text-muted">
          {links.map((l) => (
            <li key={l.id} className="flex items-center gap-2">
              <span className="flex-1">Link from {relativeTime(l.createdAt)}, works until {new Date(l.expiresAt).toLocaleDateString()}</span>
              <button className="underline" onClick={() => api.removeCopyLink(app.id, l.id).then(() => (setUrl(null), load()), (e: Error) => onError(e.message))}>Turn off</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** In your own copy: a newer version from whoever made the original. Nothing changes until you take it. */
export function CopyUpdate({ app, onTaken, onError }: { app: App; onTaken: (a: App) => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const update = app.copy?.update;
  if (!update) return null;
  return (
    <Notice>
      <div className="space-y-2">
        <p><strong>There's a newer version</strong> of {app.name} from its maker{update.message ? `: ${update.message}` : "."}</p>
        {update.changes.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm">{update.changes.map((c) => <li key={c}>{c}</li>)}</ul>}
        <p className="text-sm">What you added stays, and you can go back. If you changed the code yourself, this replaces your version.</p>
        <button className={buttonClass} disabled={busy} onClick={() => (setBusy(true), api.takeCopyUpdate(app.id, update.deploymentId).then(onTaken, (e: Error) => onError(e.message)).finally(() => setBusy(false)))}>
          {busy ? "Updating…" : "Update"}
        </button>
      </div>
    </Notice>
  );
}

const DID: Record<Did["kind"], (detail: string | null) => string> = {
  live: (n) => `made version ${n} live`,
  admin: () => "made someone an admin",
  not_admin: () => "made an admin a member",
  removed: () => "removed someone",
  download: () => "downloaded the data they can see",
  secret: (n) => `set the key “${n}”`,
};
/** What the people who run an app did with it. Everyone in the app can see it. */
export function Activity({ appId }: { appId: string }) {
  const [list, setList] = useState<Did[] | null>(null);
  useEffect(() => {
    api.activity(appId).then((r) => setList(r.activity), () => setList([]));
  }, [appId]);
  if (!list) return null;
  if (!list.length) return <p className="text-sm text-muted">Nothing yet.</p>;
  return (
    <ul className="space-y-1.5 text-sm">
      {list.map((a) => (
        <li key={a.id}><span className="font-medium">{a.by}</span> {DID[a.kind](a.detail)} <span className="text-muted">{relativeTime(a.at)}</span></li>
      ))}
    </ul>
  );
}
