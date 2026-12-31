import { CONTENT, CONTENT_KINDS, type Content } from "@lineform/contracts";
import { useState } from "react";
import { api, type App } from "../api";
import { AgeLine, buttonClass, subtleButtonClass } from "../components";
import { AppIcon } from "../icon";
import { Link } from "../router";
import { useWorkspace } from "../shell";

/** What's in an app that isn't for everyone (ADR-054). Lineform works out the age. What the code says stays ticked: both count. */
export function WhatsInIt({ app, onSaved, onError }: { app: App; onSaved: (a: App) => void; onError: (m: string) => void }) {
  const code = app.content?.code ?? [];
  const [ticked, setTicked] = useState<Content[]>(app.content?.here ?? []);
  const [busy, setBusy] = useState(false);
  const answered = !!app.content?.here;
  const dirty = !answered || [...ticked].sort().join() !== [...app.content!.here!].sort().join();
  const save = () => {
    setBusy(true);
    api.updateApp(app.id, { contains: ticked }).then(onSaved, (e: Error) => onError(e.message)).finally(() => setBusy(false));
  };
  const none = ticked.length === 0;
  return (
    <fieldset className="space-y-2 text-sm">
      <legend className="text-muted">What is it about, or does it show often? A passing mention doesn't count.</legend>
      {CONTENT_KINDS.map((k) => {
        const fromCode = code.includes(k);
        return (
          <label key={k} className="flex items-center gap-2.5">
            <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={fromCode || ticked.includes(k)} disabled={fromCode} onChange={(e) => setTicked(e.target.checked ? [...ticked, k] : ticked.filter((t) => t !== k))} />
            <span className="flex-1">{CONTENT[k].label[0]!.toUpperCase() + CONTENT[k].label.slice(1)}{fromCode && <span className="text-muted"> (its code says so)</span>}</span>
            <span className="text-muted">{CONTENT[k].age}+</span>
          </label>
        );
      })}
      <button type="button" className={buttonClass} disabled={busy || !dirty} onClick={save}>{!dirty ? "Saved" : none && !code.length ? "None of these, 13+" : "Save"}</button>
    </fieldset>
  );
}

/** On the Apps page: yours with no rating yet, to answer one after another. */
export function NeedsRating({ apps }: { apps: App[] }) {
  const { reload } = useWorkspace();
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = apps.filter((a) => a.content && a.liveDeploymentId && a.ageRating === null && !a.takenDown);
  if (!list.length) return null;
  return (
    <details className="mt-6 max-w-[620px] rounded-[20px] bg-tile px-5 py-4 ring-1 ring-line">
      <summary className="cursor-pointer text-[14px] font-semibold">{list.length === 1 ? "1 app needs" : `${list.length} apps need`} an age rating</summary>
      <p className="mt-1 text-[13px] text-muted">Until you say what's in an app, people under 18 can't open it.</p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <ul className="mt-2">
        {list.map((a) => (
          <li key={a.id} className="border-t border-line py-2.5 first:border-0">
            <div className="flex items-center gap-3">
              <AppIcon app={a} size={32} />
              <Link to={`/apps/${a.id}/manage`} className="min-w-0 flex-1 truncate text-[14px] font-semibold hover:underline">{a.name}</Link>
              <button className={subtleButtonClass} aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>{open === a.id ? "Close" : "What's in it?"}</button>
            </div>
            {open === a.id && <div className="pt-3 pb-1"><WhatsInIt app={a} onSaved={() => (setError(null), setOpen(null), reload())} onError={setError} /></div>}
          </li>
        ))}
      </ul>
    </details>
  );
}
