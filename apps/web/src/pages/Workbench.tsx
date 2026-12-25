// The Workspace's other places: every draft waiting to be tried, and every problem your apps hit, across apps.
import { Bug, FlaskConical } from "lucide-react";
import { useState } from "react";
import { api, isAdmin } from "../api";
import { buttonClass, subtleButtonClass } from "../components";
import { AppIcon } from "../icon";
import { Link, navigate } from "../router";
import { useDrafts, useWorkspace, Workspace } from "../shell";
import { sourceLabel } from "../versions";

function Frame({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <Workspace>
      <div className="mx-auto max-w-4xl space-y-6 px-5 py-7 sm:px-9">
        <header>
          <h1 className="text-[30px] font-extrabold tracking-[-0.03em]">{title}</h1>
          <p className="mt-1 text-sm text-muted">{intro}</p>
        </header>
        {children}
      </div>
    </Workspace>
  );
}

export function Drafts() {
  const drafts = useDrafts();
  const { reload } = useWorkspace();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <Frame title="Drafts" intro="New versions of your apps that nobody has made live yet. Try one with test data, then make it live.">
      {drafts.length === 0 ? (
        <Empty icon={<FlaskConical className="size-6" />} text="No drafts waiting. When Claude, the CLI or the editor saves a version, it shows up here." />
      ) : (
        <ul className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
          {drafts.map((app) => {
            const d = app.pendingDeployment!;
            return (
              <li key={app.id} className="flex flex-wrap items-center gap-4 border-t border-line px-5 py-4 first:border-0">
                <AppIcon app={app} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">
                    {app.name} <span className="font-medium text-muted">version {d.number}</span>
                  </p>
                  <p className="truncate text-[13px] text-muted">
                    {d.message ? `"${d.message}"` : "No description"} {sourceLabel(d.createdVia) && `· ${sourceLabel(d.createdVia)}`}
                    {d.status === "source_only" && " · needs building"}
                  </p>
                </div>
                <Link to={`/apps/${app.id}/manage`} className={subtleButtonClass}>
                  App page
                </Link>
                <button className={buttonClass} onClick={() => navigate(d.status === "ready" ? `/apps/${app.id}/preview/${d.id}` : `/apps/${app.id}`)}>
                  {d.status === "ready" ? "Try it" : "Build and try"}
                </button>
                {d.status === "ready" && (
                  <button
                    className={subtleButtonClass}
                    disabled={!!busy}
                    onClick={async () => {
                      setBusy(app.id);
                      try {
                        await api.promote(app.id, d.id);
                        reload();
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    {busy === app.id ? "Making it live…" : "Make live"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Frame>
  );
}

export function Problems() {
  const { apps, errors } = useWorkspace();
  const all = apps ? apps.owned.concat(apps.shared) : [];
  const withErrors = all.filter((a) => (errors[a.id]?.length ?? 0) > 0);
  return (
    <Frame title="Problems" intro="Errors people hit in your apps over the last 30 days, newest first. Claude can read these too, to fix them.">
      {withErrors.length === 0 ? (
        <Empty icon={<Bug className="size-6" />} text="No errors in the last 30 days." />
      ) : (
        withErrors.map((app) => (
          <section key={app.id} className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
            <Link to={`/apps/${app.id}/manage`} className="flex items-center gap-3 border-b border-line px-5 py-3.5 hover:bg-surface">
              <AppIcon app={app} size={32} />
              <span className="flex-1 font-bold">{app.name}</span>
              <span className="text-[13px] font-semibold text-red-600">{errors[app.id]!.length} recorded</span>
            </Link>
            <ul>
              {[...errors[app.id]!]
                .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
                .map((e, i) => (
                  <li key={i} className="border-t border-line px-5 py-3 first:border-0">
                    <p className="font-mono text-[13px] break-words">{e.message}</p>
                    <p className="mt-1 text-xs text-muted">
                      {e.count} time{e.count > 1 ? "s" : ""} · {e.people} {e.people === 1 ? "person" : "people"} · version{e.versions.length > 1 ? "s" : ""} {e.versions.join(", ")} · last{" "}
                      {new Date(e.lastSeen).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                    </p>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </Frame>
  );
}

function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[20px] bg-tile px-6 py-14 text-center text-sm text-muted ring-1 ring-line">
      <span className="grid size-12 place-items-center rounded-2xl bg-brand/10 text-brand">{icon}</span>
      {text}
    </div>
  );
}

/** The Studio (for everyone): requests people made, versions to try, problems, and how to make a new app. */
export function Studio() {
  const { requests, apps, errors, reload, newApp } = useWorkspace();
  const drafts = useDrafts();
  const byId = new Map((apps ? apps.owned.concat(apps.shared) : []).map((a) => [a.id, a]));
  const problems = [...byId.values()].filter((a) => (errors[a.id]?.length ?? 0) > 0);
  const act = async (appId: string, id: string, status: "done" | "dismissed") => {
    await api.setRequestStatus(appId, id, status);
    reload();
  };
  return (
    <Frame title="Studio" intro="Where apps get made and changed: what people asked for, versions to try, and problems.">
      <div className="flex justify-end">
        <button className={buttonClass} onClick={newApp}>Make a new app</button>
      </div>
      <section className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
        <h2 className="px-5 pt-4 pb-2 text-[17px] font-bold">Requests</h2>
        {requests.length === 0 && <p className="px-5 pb-5 text-sm text-muted">No open requests. Anyone in an app can ask for a change from the Library.</p>}
        {requests.map((r) => {
          const app = byId.get(r.appId);
          const admin = app && isAdmin(app.role);
          return (
            <div key={r.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3.5">
              {app && <AppIcon app={app} size={32} />}
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.text}</p>
                <p className="text-xs text-muted">{r.appName} · asked by {r.author.isYou ? "you" : r.author.name}</p>
              </div>
              {admin && (
                <button className={subtleButtonClass} onClick={() => navigator.clipboard.writeText(`In Euclid, build this request for the app ${r.appName} (id ${r.appId}, request ${r.id}): ${r.text}`)}>
                  Copy for Claude
                </button>
              )}
              {admin && <button className={subtleButtonClass} onClick={() => act(r.appId, r.id, "done")}>Done</button>}
              {(admin || r.author.isYou) && <button className={subtleButtonClass} onClick={() => act(r.appId, r.id, "dismissed")}>{admin ? "Dismiss" : "Withdraw"}</button>}
            </div>
          );
        })}
      </section>
      {drafts.length > 0 && (
        <Link to="/drafts" className="block rounded-[20px] bg-tile px-5 py-4 font-semibold ring-1 ring-line hover:ring-brand">
          {drafts.length} version{drafts.length > 1 ? "s" : ""} to try →
        </Link>
      )}
      {problems.length > 0 && (
        <Link to="/problems" className="block rounded-[20px] bg-tile px-5 py-4 font-semibold text-red-600 ring-1 ring-line hover:ring-red-300">
          Problems in {problems.map((a) => a.name).join(", ")} →
        </Link>
      )}
      <section className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
        <h2 className="px-5 pt-4 pb-2 text-[17px] font-bold">Apps you make</h2>
        {[...byId.values()].filter((a) => isAdmin(a.role)).length === 0 && (
          <p className="px-5 pb-5 text-sm text-muted">None yet. Make one with Claude or from the template: see "Make a new app".</p>
        )}
        {[...byId.values()]
          .filter((a) => isAdmin(a.role))
          .map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
              <AppIcon app={a} size={36} />
              <div className="min-w-0 flex-1">
                <p className="font-bold">{a.name}</p>
                <p className="text-xs text-muted">
                  {a.liveDeploymentNumber ? `Version ${a.liveDeploymentNumber} is live` : "Not live yet"}
                  {a.pendingDeployment ? ` · version ${a.pendingDeployment.number} to try` : ""}
                </p>
              </div>
              <Link to={`/apps/${a.id}/code`} className={subtleButtonClass}>Edit code</Link>
              <Link to={`/apps/${a.id}/manage`} className={subtleButtonClass}>App page</Link>
            </div>
          ))}
      </section>
    </Frame>
  );
}
