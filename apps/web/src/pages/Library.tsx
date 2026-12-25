import { CardFrame, localDate } from "@euclid/shell-kit/card";
import { useEffect, useMemo, useState } from "react";
import { api, isAdmin, type App } from "../api";
import { Notice, Spinner } from "../components";
import { AppIcon } from "../icon";
import { Link, navigate } from "../router";
import { useWorkspace, Workspace } from "../shell";
import { lastOpened } from "../versions";
import { DeskView, type Card } from "./Desk";

// The Library: apps you use, as finished apps. Today (each app's live card, ADR-029), then a shelf of big icons, or the
// Desk (your own arrangement). Versions and building live in the Studio.

export function Library() {
  const { account, apps, error } = useWorkspace();
  const [cards, setCards] = useState<Record<string, Card>>({});
  const [mode, setMode] = useState<"shelf" | "desk">(() => (localStorage.getItem("euclid.library.mode") === "desk" ? "desk" : "shelf"));
  const [asking, setAsking] = useState<App | null>(null);
  useEffect(() => localStorage.setItem("euclid.library.mode", mode), [mode]);
  useEffect(() => {
    api.cards(localDate()).then(
      async ({ cards: list }) => {
        const loaded = await Promise.all(list.map((c) => api.cardHtml(c.deploymentId).then((html) => [c.appId, { html, data: c.data }] as const, () => null)));
        setCards(Object.fromEntries(loaded.filter((x): x is readonly [string, Card] => !!x)));
      },
      () => {},
    );
  }, []);
  const all = useMemo(() => {
    const opened = lastOpened();
    return (apps ? apps.owned.concat(apps.shared) : []).sort((a, b) => (opened[b.id] ?? 0) - (opened[a.id] ?? 0) || a.name.localeCompare(b.name));
  }, [apps]);
  const today = all.filter((a) => cards[a.id]);

  return (
    <Workspace bleed>
      <div className="absolute inset-0 flex flex-col">
        <div className="flex items-center gap-4 px-5 pt-6 pb-4 sm:px-9">
          <h1 className="text-[30px] font-extrabold tracking-[-0.03em]">Library</h1>
          <span className="flex-1" />
          <div className="flex gap-0.5 rounded-xl bg-tile p-1 ring-1 ring-line">
            {(["shelf", "desk"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={`h-8 rounded-[9px] px-3.5 text-[13.5px] capitalize ${mode === m ? "bg-ink font-bold text-surface" : "font-medium text-muted hover:text-ink"}`}>
                {m}
              </button>
            ))}
          </div>
        </div>
        {error && <div className="px-9"><Notice tone="error">{error}</Notice></div>}
        {!apps && !error && <div className="px-9"><Spinner /></div>}
        {apps && mode === "desk" && (
          <div className="relative min-h-0 flex-1">
            <DeskView apps={all} cards={cards} me={account.id} />
          </div>
        )}
        {apps && mode === "shelf" && (
          <div className="min-h-0 flex-1 overflow-auto px-5 pb-16 sm:px-9">
            {today.length > 0 && (
              <section className="mb-10">
                <h2 className="mb-3 text-[13px] font-semibold text-muted">Today</h2>
                <div className="flex gap-5 overflow-x-auto pb-2">
                  {today.map((a) => (
                    <Link key={a.id} to={`/apps/${a.id}`} aria-label={`${a.name} card`} className="shrink-0 transition hover:-translate-y-0.5">
                      <CardFrame html={cards[a.id]!.html} data={cards[a.id]!.data} size="small" me={account.id} icon={<AppIcon app={a} size={35} />} />
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <h2 className="mb-5 text-[13px] font-semibold text-muted">Apps</h2>
            {all.length === 0 ? (
              <Notice>No apps yet. Make one from the Studio.</Notice>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-8 gap-y-10">
                {all.map((a) => (
                  <li key={a.id}>
                    <ShelfApp app={a} onAsk={() => setAsking(a)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {asking && <RequestDialog app={asking} onClose={() => setAsking(null)} />}
    </Workspace>
  );
}

/** One app on the shelf: its icon, big, and its name. The menu offers a request and, for its makers, its pages. */
function ShelfApp({ app, onAsk }: { app: App; onAsk: () => void }) {
  const [menu, setMenu] = useState(false);
  const note = app.liveNote && localStorage.getItem("euclid.whatsNew") !== "off" && Date.now() - Date.parse(app.liveNote.since) < 30 * 864e5 ? app.liveNote : null;
  return (
    <div className="group relative">
      <Link to={`/apps/${app.id}`} className="flex flex-col items-start gap-3">
        <span className="transition duration-200 group-hover:-translate-y-1">
          <AppIcon app={app} size={104} shadow />
        </span>
        <span className="text-[17px] font-extrabold tracking-[-0.01em]">{app.name}</span>
      </Link>
      {app.role !== "owner" && <p className="-mt-2 text-[13px] text-muted">Shared with you</p>}
      {note && <p className="mt-1 line-clamp-2 text-[13px] text-brand">New: {note.message}</p>}
      <button aria-label={`${app.name} options`} onClick={() => setMenu((m) => !m)} className="absolute top-0 left-[78px] grid size-7 place-items-center rounded-full bg-tile text-muted opacity-0 shadow ring-1 ring-line transition group-hover:opacity-100 focus:opacity-100">
        ⋯
      </button>
      {menu && (
        <div className="absolute top-9 left-[78px] z-20 w-48 overflow-hidden rounded-xl bg-menu py-1 text-sm shadow-xl ring-1 ring-line" onMouseLeave={() => setMenu(false)}>
          <button className="block w-full px-3 py-2 text-left hover:bg-surface" onClick={() => navigate(`/apps/${app.id}`)}>Open</button>
          <button className="block w-full px-3 py-2 text-left hover:bg-surface" onClick={() => { setMenu(false); onAsk(); }}>Request a change</button>
          {isAdmin(app.role) && <Link to={`/apps/${app.id}/manage`} className="block px-3 py-2 hover:bg-surface">App page</Link>}
          {isAdmin(app.role) && <Link to={`/apps/${app.id}/code`} className="block px-3 py-2 hover:bg-surface">Edit code</Link>}
        </div>
      )}
    </div>
  );
}

/** Ask an app's makers for a change. Shows what's already been asked, so people don't ask twice. */
export function RequestDialog({ app, onClose }: { app: App; onClose: () => void }) {
  const { reload } = useWorkspace();
  const [text, setText] = useState("");
  const [open, setOpen] = useState<{ id: string; text: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    api.appRequests(app.id).then((r) => setOpen(r.requests.filter((x) => x.status === "open")), () => {});
  }, [app.id]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md space-y-4 rounded-3xl bg-menu p-6 shadow-2xl ring-1 ring-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <AppIcon app={app} size={40} />
          <h2 className="text-xl font-extrabold tracking-tight">Request a change to {app.name}</h2>
        </div>
        {sent ? (
          <p className="text-sm text-muted">Sent. The people who make {app.name} will see it in their Studio.</p>
        ) : (
          <>
            <textarea autoFocus value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="What should it do differently?" className="h-28 w-full resize-none rounded-xl bg-surface p-3 text-[15px] outline-none ring-1 ring-line focus:ring-2 focus:ring-brand" />
            {open.length > 0 && (
              <div className="space-y-1 text-[13px] text-muted">
                <p className="font-semibold">Already asked</p>
                {open.slice(0, 4).map((r) => <p key={r.id} className="truncate">· {r.text}</p>)}
              </div>
            )}
          </>
        )}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="h-9 rounded-[10px] px-3.5 text-sm font-semibold text-muted hover:text-ink">{sent ? "Done" : "Cancel"}</button>
          {!sent && (
            <button
              disabled={!text.trim() || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api.createRequest(app.id, text);
                  setSent(true);
                  reload();
                } finally {
                  setBusy(false);
                }
              }}
              className="h-9 rounded-[10px] bg-brand px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Sending…" : "Send request"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
