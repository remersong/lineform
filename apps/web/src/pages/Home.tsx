// Home: your apps first (the ones you opened last, as their live cards), then what's going on around them: your ideas,
// requests waiting on you, what changed, and the people you share apps with. Panels with nothing real in them don't show.
import { X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api, isAdmin, type App, type Idea } from "../api";
import { CardGrid } from "../cards";
import { Notice, Spinner } from "../components";
import { AppIcon } from "../icon";
import { Invitations } from "../invitations";
import { Link } from "../router";
import { isUntouched, useAllApps, useWorkspace, Workspace } from "../shell";
import { lastOpened, relativeTime } from "../versions";

export function openedLabel(app: App) {
  const at = lastOpened()[app.id];
  if (app.blocked) return `For people ${app.ageRating ?? 18} and over`;
  if (at) return `Opened ${relativeTime(new Date(at).toISOString())}`;
  if (app.role !== "owner" && app.ownerName) return `From ${app.ownerName}`;
  if (app.takenDown) return "Taken down";
  return app.liveDeploymentId ? "" : "Not live yet";
}

export function Home() {
  const { apps, error, newApp, invitations } = useWorkspace();
  const all = useAllApps();
  return (
    <Workspace>
      <div className="mx-auto max-w-[1280px] px-5 py-7 sm:px-9">
        <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">Home</h1>
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        <Invitations className="mt-5 max-w-[620px]" />
        {!apps && !error && <Spinner />}
        {apps && all.length === 0 && invitations.incoming.length === 0 && (
          <div className="mt-6 flex items-center gap-4 rounded-[20px] bg-tile p-5 ring-1 ring-line">
            <p className="flex-1 font-semibold">No apps yet.</p>
            <button onClick={newApp} className="h-9 rounded-[10px] bg-brand px-4 text-[13.5px] font-semibold text-white">Make one</button>
          </div>
        )}
        {all.length > 0 && (
          <section className="mt-5">
            <div className="mb-3 flex items-baseline">
              <h2 className="text-[15px] font-bold">Jump back in</h2>
              <span className="flex-1" />
              <Link to="/apps" className="text-[13px] font-semibold text-muted hover:text-ink">All apps</Link>
            </div>
            <CardGrid apps={all} min={270} maxCols={4} rows={1} meta={openedLabel} />
          </section>
        )}
        {apps && (
          <div className="mt-9 grid items-start gap-[18px] lg:grid-cols-[1.15fr_1fr_0.9fr]">
            <Ideas />
            <RequestsPanel />
            <div className="grid gap-[18px]">
              <Activity />
              <People />
            </div>
          </div>
        )}
      </div>
    </Workspace>
  );
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-[20px] bg-tile px-5 pt-[18px] pb-3 ring-1 ring-line">
      <div className="mb-2.5 flex items-center">
        <h2 className="text-[15px] font-bold">{title}</h2>
        <span className="flex-1" />
        {action}
      </div>
      {children}
    </section>
  );
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function Ideas() {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);
  useEffect(() => {
    api.ideas().then((r) => setIdeas(r.ideas), () => setIdeas([]));
  }, []);
  const save = async () => {
    if (!text.trim()) return;
    const idea = await api.createIdea(text);
    setIdeas((list) => [idea, ...(list ?? [])]);
    setText("");
  };
  const remove = async (id: string) => {
    setIdeas((list) => list?.filter((i) => i.id !== id) ?? null);
    await api.deleteIdea(id).catch(() => {});
  };
  const shown = all ? ideas : ideas?.slice(0, 5);
  return (
    <Panel title="Ideas">
      <textarea
        value={text}
        maxLength={1000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && save()}
        aria-label="New idea"
        className="block h-[84px] w-full resize-none rounded-[14px] bg-surface px-3.5 py-3 text-[14px] leading-[1.45] ring-1 ring-line outline-none focus:ring-2 focus:ring-brand"
      />
      <button onClick={save} disabled={!text.trim()} className="mt-2.5 h-[30px] rounded-[9px] bg-brand px-3.5 text-[12.5px] font-semibold text-white transition disabled:opacity-30">
        Save idea
      </button>
      {!!shown?.length && (
        <ul className="mt-3.5">
          {shown.map((i) => (
            <li key={i.id} className="group flex gap-2.5 border-t border-line py-2.5 text-[13.5px]">
              <span className="shrink-0 text-muted">{shortDate(i.createdAt)}</span>
              <span className="min-w-0 flex-1 break-words">{i.text}</span>
              <a href={`/start/compare#idea=${encodeURIComponent(i.text)}`} className="shrink-0 self-start font-semibold text-brand hover:underline dark:text-[#8ab0ff]">Make it</a>
              <button aria-label="Delete idea" onClick={() => remove(i.id)} className="shrink-0 self-start text-muted opacity-0 transition group-hover:opacity-100 hover:text-ink focus-visible:opacity-100">
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(ideas?.length ?? 0) > 5 && (
        <button onClick={() => setAll(!all)} className="pb-1 text-[12.5px] font-semibold text-muted hover:text-ink">
          {all ? "Show fewer" : `Show all ${ideas!.length}`}
        </button>
      )}
    </Panel>
  );
}

function RequestsPanel() {
  const { requests, apps, reload } = useWorkspace();
  const byId = new Map((apps ? apps.owned.concat(apps.shared) : []).map((a) => [a.id, a]));
  if (requests.length === 0) return null;
  return (
    <Panel title="Requests" action={<Link to="/requests" className="text-[12.5px] font-semibold text-muted hover:text-ink">See all</Link>}>
      {requests.slice(0, 5).map((r) => {
        const app = byId.get(r.appId);
        return (
          <div key={r.id} className="flex items-center gap-3 border-t border-line py-2.5">
            {app && <AppIcon app={app} size={28} />}
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold">{r.text}</p>
              <p className="text-[12px] text-muted">{r.author.isYou ? "You" : r.author.name} · {relativeTime(r.createdAt)}</p>
            </div>
            {app && isAdmin(app.role) && (
              <button
                onClick={async () => {
                  await api.setRequestStatus(r.appId, r.id, "done");
                  reload();
                }}
                className="shrink-0 rounded-[8px] px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-brand/10"
              >
                Done
              </button>
            )}
          </div>
        );
      })}
    </Panel>
  );
}

type Event = { at: string; app: App; text: ReactNode; to: string };

function Activity() {
  const { apps, errors, members, account } = useWorkspace();
  const events = useMemo(() => {
    const out: Event[] = [];
    const month = Date.now() - 30 * 864e5;
    for (const app of apps ? apps.owned.concat(apps.shared) : []) {
      const d = app.pendingDeployment;
      // A version that still needs building gets built when you try it (the runner offers "Build and try").
      if (d && !isUntouched(app)) out.push({ at: d.createdAt, app, text: <><b>{app.name}</b> version {d.number} is ready to try</>, to: d.status === "ready" ? `/apps/${app.id}/preview/${d.id}` : `/apps/${app.id}` });
      if (app.liveNote && localStorage.getItem("lineform.whatsNew") !== "off") out.push({ at: app.liveNote.since, app, text: <><b>{app.name}</b>: {app.liveNote.message}</>, to: `/apps/${app.id}` });
      const errs = errors[app.id] ?? [];
      if (errs.length) {
        const last = errs.reduce((m, e) => (e.lastSeen > m ? e.lastSeen : m), "");
        out.push({ at: last, app, text: <><b>{app.name}</b> hit {errs.length} error{errs.length > 1 ? "s" : ""}</>, to: "/problems" });
      }
      for (const m of members[app.id] ?? []) {
        if (m.role !== "owner" && m.accountId !== account.id) out.push({ at: m.addedAt, app, text: <><b>{m.name}</b> joined {app.name}</>, to: `/apps/${app.id}/manage` });
      }
    }
    return out.filter((e) => Date.parse(e.at) > month).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  }, [apps, errors, members, account.id]);
  if (events.length === 0) return null;
  return (
    <Panel title="Activity">
      {events.map((e, i) => (
        <Link key={i} to={e.to} className="-mx-2 flex gap-2.5 rounded-[10px] border-t border-line px-2 py-2.5 text-[13.5px] leading-snug first:border-0 hover:bg-surface">
          <AppIcon app={e.app} size={24} />
          <div className="min-w-0">
            <p className="[&_b]:font-semibold">{e.text}</p>
            <p className="text-[12px] text-muted">{relativeTime(e.at)}</p>
          </div>
        </Link>
      ))}
    </Panel>
  );
}

function People() {
  const { apps, members, account } = useWorkspace();
  const people = useMemo(() => {
    const map = new Map<string, { name: string; apps: string[] }>();
    const add = (id: string, name: string, app: string) => {
      if (id === account.id) return;
      const p = map.get(id) ?? { name, apps: [] };
      if (!p.apps.includes(app)) p.apps.push(app);
      map.set(id, p);
    };
    for (const app of apps ? apps.owned.concat(apps.shared) : []) {
      for (const m of members[app.id] ?? []) m.name !== "Someone" && add(m.accountId, m.name, app.name);
      if (app.role !== "owner" && app.ownerName) add(app.ownerId, app.ownerName, app.name);
    }
    return [...map.entries()].sort((a, b) => b[1].apps.length - a[1].apps.length).slice(0, 6);
  }, [apps, members, account.id]);
  if (people.length === 0) return null;
  const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <Panel title="People">
      {people.map(([id, p]) => (
        <div key={id} className="flex items-center gap-2.5 py-1.5">
          <span className="grid size-[30px] shrink-0 place-items-center rounded-full text-[12px] font-bold text-white" style={{ background: `hsl(${hue(id)} 62% 48%)` }}>
            {p.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold">{p.name}</p>
            <p className="truncate text-[12px] text-muted">{p.apps.join(", ")}</p>
          </div>
        </div>
      ))}
    </Panel>
  );
}
