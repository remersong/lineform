// People: your connections (ADR-033): the people you know on Lineform, from sharing apps. Share any app you help make
// with one of them in a tap; remove a connection without anyone leaving an app.
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { api, isAdmin, type Connection, type ConnectionRequest, type JoinRequest } from "../api";
import { navigate } from "../router";
import { Notice, Spinner } from "../components";
import { AppIcon } from "../icon";
import { useAllApps, useWorkspace, Workspace } from "../shell";

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const since = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function People() {
  const { reload } = useWorkspace();
  const apps = useAllApps();
  const [people, setPeople] = useState<Connection[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [requests, setRequests] = useState<{ incoming: ConnectionRequest[]; outgoing: ConnectionRequest[] }>({ incoming: [], outgoing: [] });
  const [joins, setJoins] = useState<JoinRequest[]>([]);
  const [code, setCode] = useState("");
  const load = () =>
    Promise.all([
      api.connections().then((r) => setPeople(r.connections)),
      api.connectionRequests().then(setRequests),
      api.joinRequests().then((r) => setJoins(r.requests)),
    ]).catch((e: Error) => setError(e.message));
  const letIn = async (r: JoinRequest, approve: boolean) => {
    setJoins((j) => j.filter((x) => x.id !== r.id));
    await api.answerJoinRequest(r.appId, r.id, approve).catch((e: Error) => setError(e.message));
    load();
    reload();
  };
  const answer = async (r: ConnectionRequest, accept: boolean) => {
    setRequests((q) => ({ incoming: q.incoming.filter((x) => x.id !== r.id), outgoing: q.outgoing.filter((x) => x.id !== r.id) }));
    await (accept ? api.acceptConnection(r.id) : api.dropConnectionRequest(r.id)).catch((e: Error) => setError(e.message));
    load();
  };
  useEffect(() => {
    load();
  }, []);

  const share = async (person: Connection, appId: string) => {
    setBusy(appId);
    try {
      await api.addConnection(appId, person.id);
      await load();
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (person: Connection) => {
    if (!confirm(`Remove ${person.name} from your connections? They stay in any apps you share.`)) return;
    setPeople((list) => list?.filter((p) => p.id !== person.id) ?? null);
    await api.removeConnection(person.id).catch((e: Error) => (setError(e.message), load()));
  };

  return (
    <Workspace>
      <div className="mx-auto max-w-[860px] space-y-5 px-5 py-7 sm:px-9">
        <div>
          <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">People</h1>
          <p className="mt-1 text-[14px] text-muted">You're connected with the people you share apps with. Share another app with them here.</p>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) navigate(`/join/${encodeURIComponent(code.trim())}`);
          }}
          className="flex items-center gap-2 rounded-[16px] bg-tile p-2 pl-4 ring-1 ring-line"
        >
          <span className="text-[14px] font-semibold whitespace-nowrap">Have a code?</span>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCD-2345"
            aria-label="Invite code"
            className="h-9 min-w-0 flex-1 rounded-[10px] bg-surface px-3 font-mono text-[14px] tracking-wider uppercase outline-none focus:ring-2 focus:ring-brand/40"
          />
          <button disabled={!code.trim()} className="h-9 rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white disabled:opacity-40">
            Join
          </button>
        </form>
        {joins.length > 0 && (
          <section>
            <h2 className="mb-2 text-[13px] font-semibold text-muted">Asking to join</h2>
            <ul className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
              {joins.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3.5 first:border-0">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full text-[15px] font-bold text-white" style={{ background: `hsl(${hue(r.id)} 55% 50%)` }}>
                    {r.name.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{r.name}</p>
                    <p className="text-[12.5px] text-muted">
                      {r.space ? `${r.space} in ${r.app}` : r.app} · {since(r.at)}
                    </p>
                  </div>
                  <button onClick={() => letIn(r, true)} className="h-9 rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white">Let in</button>
                  <button onClick={() => letIn(r, false)} className="h-9 rounded-[10px] px-2.5 text-[13px] font-semibold text-muted hover:text-ink">Decline</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {requests.incoming.length > 0 && (
          <section>
            <h2 className="mb-2 text-[13px] font-semibold text-muted">Asking to connect</h2>
            <ul className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
              {requests.incoming.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3.5 first:border-0">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full text-[15px] font-bold text-white" style={{ background: `hsl(${hue(r.id)} 55% 50%)` }}>
                    {r.name.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{r.name}</p>
                    <p className="text-[12.5px] text-muted">{r.app ? `From ${r.app}` : "Wants to connect"} · {since(r.at)}</p>
                  </div>
                  <button onClick={() => answer(r, true)} className="h-9 rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white">Connect</button>
                  <button onClick={() => answer(r, false)} className="h-9 rounded-[10px] px-2.5 text-[13px] font-semibold text-muted hover:text-ink">Decline</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!people && !error && <Spinner />}
        {people?.length === 0 && (
          <div className="rounded-[20px] bg-tile p-6 text-center ring-1 ring-line">
            <p className="font-semibold">No connections yet</p>
            <p className="mt-1 text-[14px] text-muted">Share an app from its page, and the people who join show up here.</p>
          </div>
        )}
        {!!people?.length && (
          <ul className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
            {people.map((person) => {
              const shared = new Set(person.apps.map((a) => a.id));
              const canShare = apps.filter((a) => isAdmin(a.role) && !shared.has(a.id));
              return (
                <li key={person.id} className="border-t border-line first:border-0">
                  <div className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full text-[15px] font-bold text-white" style={{ background: `hsl(${hue(person.id)} 55% 50%)` }}>
                      {person.name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{person.name}</p>
                      <p className="text-[12.5px] text-muted">
                        {person.via ? `Connected through ${person.via}` : "Connected"} · {since(person.since)}
                      </p>
                    </div>
                    <div className="flex -space-x-1.5">
                      {person.apps.slice(0, 5).map((a) => (
                        <span key={a.id} title={a.name} className="rounded-[8px] ring-2 ring-tile">
                          <AppIcon app={a} size={26} />
                        </span>
                      ))}
                    </div>
                    {canShare.length > 0 && (
                      <button onClick={() => setOpen(open === person.id ? null : person.id)} className="h-9 rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white">
                        Share an app
                      </button>
                    )}
                    <button onClick={() => remove(person)} className="h-9 rounded-[10px] px-2.5 text-[13px] font-semibold text-muted hover:text-ink">
                      Remove
                    </button>
                  </div>
                  {open === person.id && (
                    <div className="flex flex-wrap gap-2 border-t border-line bg-surface px-5 py-3">
                      {canShare.map((a) => (
                        <button
                          key={a.id}
                          onClick={() => share(person, a.id)}
                          disabled={!!busy}
                          className="flex h-10 items-center gap-2 rounded-[12px] bg-tile pr-3.5 pl-1.5 text-[14px] font-semibold ring-1 ring-line transition hover:ring-brand disabled:opacity-50"
                        >
                          <AppIcon app={a} size={28} />
                          {a.name}
                          {busy === a.id && <span className="size-3.5 animate-spin rounded-full border-2 border-brand border-t-transparent" />}
                        </button>
                      ))}
                      <p className="flex w-full items-center gap-1.5 pt-1 text-[12.5px] text-muted">
                        <Check className="size-3.5" /> They join as a member; change their role on the app's page.
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {requests.outgoing.length > 0 && (
          <p className="text-[13px] text-muted">
            Waiting on {requests.outgoing.map((r) => r.name).join(", ")}.{" "}
            {requests.outgoing.map((r) => (
              <button key={r.id} onClick={() => answer(r, false)} className="mr-2 font-semibold text-ink underline-offset-2 hover:underline">
                Cancel {r.name}
              </button>
            ))}
          </p>
        )}
      </div>
    </Workspace>
  );
}
