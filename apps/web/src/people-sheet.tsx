// The shell's people screens for a running app (ADR-033): pick people, add people, ask to connect. The app asks over
// the bridge; the person decides here, in the shell's own UI, and the app learns only the result.
import type { ConnectReply, PickedPerson } from "@euclid/bridge";
import { Check, Copy, Link2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type App, type AppPerson, type Connection } from "./api";

type Request =
  | { kind: "pick"; options: { title?: string; multiple?: boolean; include?: "members" | "connections" }; resolve: (p: PickedPerson[]) => void }
  | { kind: "invite"; resolve: (added: number) => void }
  | { kind: "connect"; id: string; resolve: (s: ConnectReply["status"]) => void };

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
function Avatar({ id, name }: { id: string; name: string }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full text-[14px] font-bold text-white" style={{ background: `hsl(${hue(id)} 55% 50%)` }}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Returns the sheet to render and the three handlers for hostBridge's `people` option. */
export function usePeopleSheet(app: App | null, space?: { id: string; name: string }) {
  const [request, setRequest] = useState<Request | null>(null);
  const handlers = {
    pick: useCallback((options: Extract<Request, { kind: "pick" }>["options"]) => new Promise<PickedPerson[]>((resolve) => setRequest({ kind: "pick", options, resolve })), []),
    invite: useCallback(() => new Promise<number>((resolve) => setRequest({ kind: "invite", resolve })), []),
    connect: useCallback((id: string) => new Promise<ConnectReply["status"]>((resolve) => setRequest({ kind: "connect", id, resolve })), []),
  };
  const close = () => setRequest(null);
  const sheet = request && app ? <PeopleSheet app={app} space={space} request={request} close={close} /> : null;
  return { sheet, handlers };
}

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className="flex max-h-[80vh] w-full max-w-[420px] flex-col overflow-hidden rounded-[24px] bg-menu shadow-2xl ring-1 ring-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 pt-4 pb-2">
          <h2 className="flex-1 text-[18px] font-extrabold tracking-tight">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink">
            <X className="size-[18px]" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">{children}</div>
      </div>
    </div>
  );
}

type SpaceRef = { id: string; name: string } | undefined;

function PeopleSheet({ app, space, request, close }: { app: App; space: SpaceRef; request: Request; close: () => void }) {
  const [people, setPeople] = useState<AppPerson[] | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [canInvite, setCanInvite] = useState(false);
  const [sharerChooses, setSharerChooses] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.appPeople(app.id, space?.id).then((r) => (setPeople(r.people), setCanInvite(r.canInvite), setSharerChooses(!!r.sharerChooses)), (e: Error) => setError(e.message));
    if (request.kind !== "connect") api.connections().then((r) => setConnections(r.connections), () => {});
  }, [app.id, space?.id, request.kind]);
  const inApp = new Set(people?.map((p) => p.id));
  const outside = connections.filter((c) => !inApp.has(c.id));

  if (request.kind === "connect") return <ConnectSheet app={app} id={request.id} person={people?.find((p) => p.id === request.id)} error={error} done={(s) => (request.resolve(s), close())} />;
  if (request.kind === "invite") return <InviteSheet app={app} space={space} sharerChooses={sharerChooses} outside={outside} canInvite={canInvite} error={error} done={(n) => (request.resolve(n), close())} />;
  return <PickSheet app={app} space={space} options={request.options} people={people} outside={canInvite && request.options.include === "connections" ? outside : []} error={error} done={(p) => (request.resolve(p), close())} />;
}

function PickSheet(props: {
  app: App;
  space: SpaceRef;
  options: { title?: string; multiple?: boolean };
  people: AppPerson[] | null;
  outside: Connection[];
  error: string | null;
  done: (picked: PickedPerson[]) => void;
}) {
  const { app, space, options, people, outside, done } = props;
  const [chosen, setChosen] = useState<PickedPerson[]>([]);
  const [error, setError] = useState(props.error);
  const [busy, setBusy] = useState(false);
  // People from outside the app join it when picked (the person chose them here, in the shell).
  const finish = async (picked: PickedPerson[]) => {
    setBusy(true);
    try {
      for (const p of picked) if (outside.some((o) => o.id === p.id)) await (space ? api.addToSpace(app.id, p.id, space.id) : api.addConnection(app.id, p.id));
      done(picked);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const tap = (p: PickedPerson) => {
    if (!options.multiple) return void finish([p]);
    setChosen((c) => (c.some((x) => x.id === p.id) ? c.filter((x) => x.id !== p.id) : [...c, p]));
  };
  const Row = ({ id, name, note }: { id: string; name: string; note?: string }) => {
    const on = chosen.some((x) => x.id === id);
    return (
      <button onClick={() => tap({ id, name })} disabled={busy} className={`flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2 text-left transition hover:bg-surface ${on ? "bg-brand/10" : ""}`}>
        <Avatar id={id} name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{name}</span>
          {note && <span className="block text-[12.5px] text-muted">{note}</span>}
        </span>
        {options.multiple && <span className={`grid size-6 place-items-center rounded-full ${on ? "bg-brand text-white" : "ring-2 ring-line"}`}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>}
      </button>
    );
  };
  return (
    <Frame title={options.title ?? "Choose someone"} onClose={() => done([])}>
      {error && <p className="px-2.5 py-2 text-[13.5px] text-red-600">{error}</p>}
      {!people && <p className="px-2.5 py-4 text-[14px] text-muted">Loading…</p>}
      {people && (
        <>
          <p className="px-2.5 pt-1 pb-1 text-[12px] font-semibold text-muted">In {app.name}</p>
          {people.filter((p) => !p.isYou).map((p) => <Row key={p.id} id={p.id} name={p.name} />)}
          {people.filter((p) => !p.isYou).length === 0 && <p className="px-2.5 py-2 text-[14px] text-muted">Nobody else yet.</p>}
          {outside.length > 0 && (
            <>
              <p className="px-2.5 pt-4 pb-1 text-[12px] font-semibold text-muted">Your connections</p>
              {outside.map((c) => <Row key={c.id} id={c.id} name={c.name} note={`Joins ${app.name} when picked`} />)}
            </>
          )}
        </>
      )}
      {options.multiple && (
        <button onClick={() => finish(chosen)} disabled={!chosen.length || busy} className="mx-2.5 mt-3 h-11 w-[calc(100%-20px)] rounded-xl bg-brand font-semibold text-white disabled:opacity-40">
          {busy ? "Adding…" : chosen.length ? `Choose ${chosen.length}` : "Choose"}
        </button>
      )}
    </Frame>
  );
}

function InviteSheet(props: { app: App; space: SpaceRef; sharerChooses: boolean; outside: Connection[]; canInvite: boolean; error: string | null; done: (added: number) => void }) {
  const { app, space, sharerChooses, outside, canInvite, error: loadError, done } = props;
  // Apps with "choose": ["sharer"]: whether joining connects them with everyone, or just you.
  const [connect, setConnect] = useState<"everyone" | "sharer">("everyone");
  const [added, setAdded] = useState<string[]>([]);
  const [link, setLink] = useState<{ url: string; own: boolean; code?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(loadError);
  const add = async (c: Connection) => {
    try {
      await (space ? api.addToSpace(app.id, c.id, space.id) : api.addConnection(app.id, c.id));
      setAdded((a) => [...a, c.id]);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // In "spaces" apps a link brings people into this space, or (own) gives them the app with a space of their own.
  const makeLink = async (own = false) => {
    try {
      const where = own ? { ownSpace: true } : { spaceId: space?.id };
      const invite = await api.createInvite(app.id, "member", { ...where, code: true, ...(sharerChooses && { connect }) });
      setLink({ url: invite.url, own, code: (invite as { code?: string }).code });
      setCopied(false);
      await navigator.clipboard.writeText(invite.url).then(() => setCopied(true), () => {});
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Frame title={`Add people to ${space?.name ?? app.name}`} onClose={() => done(added.length)}>
      {error && <p className="px-2.5 py-2 text-[13.5px] text-red-600">{error}</p>}
      {!canInvite && !error && <p className="px-2.5 py-2 text-[14px] text-muted">Only the people who make {app.name} can add people. Ask them.</p>}
      {canInvite && (
        <>
          {outside.length > 0 && <p className="px-2.5 pt-1 pb-1 text-[12px] font-semibold text-muted">Your connections</p>}
          {outside.map((c) => {
            const done = added.includes(c.id);
            return (
              <div key={c.id} className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
                <Avatar id={c.id} name={c.name} />
                <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                <button onClick={() => add(c)} disabled={done} className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold ${done ? "text-emerald-600" : "bg-brand text-white"}`}>
                  {done ? <><Check className="size-3.5" /> Added</> : <><UserPlus className="size-3.5" /> Add</>}
                </button>
              </div>
            );
          })}
          <div className="mx-2.5 mt-3 rounded-[16px] bg-surface p-3">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold"><Link2 className="size-4" /> Anyone else: send a link</p>
            {sharerChooses && !link && (
              <div className="mt-2 flex items-center gap-2 text-[13px]">
                <span className="text-muted">Connect them with</span>
                {(["everyone", "sharer"] as const).map((v) => (
                  <button key={v} onClick={() => setConnect(v)} className={`h-7 rounded-full px-2.5 font-semibold ${connect === v ? "bg-ink text-surface" : "bg-tile ring-1 ring-line"}`}>
                    {v === "everyone" ? "Everyone here" : "Just me"}
                  </button>
                ))}
              </div>
            )}
            {link?.code && (
              <p className="mt-2 text-[13px] text-muted">
                Or they type <span className="font-mono text-[15px] font-bold tracking-wider text-ink select-text">{link.code}</span> on their People page.
              </p>
            )}
            {link && (
              <button onClick={() => navigator.clipboard.writeText(link.url).then(() => setCopied(true))} className="mt-2 flex w-full items-center gap-2 rounded-xl bg-tile px-3 py-2 text-left font-mono text-[12px] break-all ring-1 ring-line">
                <span className="min-w-0 flex-1">{link.url}</span>
                {copied ? <Check className="size-4 shrink-0 text-emerald-600" /> : <Copy className="size-4 shrink-0 text-muted" />}
              </button>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {(!link || link.own) && (
                <button onClick={() => makeLink(false)} className="h-9 rounded-lg bg-tile px-3 text-[13px] font-semibold ring-1 ring-line">
                  {space ? `Link to join ${space.name}` : "Make an invite link"}
                </button>
              )}
              {space && (!link || !link.own) && (
                <button onClick={() => makeLink(true)} className="h-9 rounded-lg bg-tile px-3 text-[13px] font-semibold ring-1 ring-line">
                  Link to {app.name}, with their own space
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[12px] text-muted">
              {link?.own
                ? `They get ${app.name} to use with their own people. They won't see ${space?.name}.`
                : `Works for 7 days. They sign in with their account and join as a member.`}
            </p>
          </div>
        </>
      )}
      <button onClick={() => done(added.length)} className="mx-2.5 mt-3 h-11 w-[calc(100%-20px)] rounded-xl bg-ink font-semibold text-surface">Done</button>
    </Frame>
  );
}

function ConnectSheet({ app, id, person, error: loadError, done }: { app: App; id: string; person?: AppPerson; error: string | null; done: (s: ConnectReply["status"]) => void }) {
  const [error, setError] = useState(loadError);
  const [busy, setBusy] = useState(false);
  const name = person?.name ?? "them";
  const send = async () => {
    setBusy(true);
    try {
      done((await api.requestConnection(id, app.id)).status);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  const already = person?.connection === "connected";
  return (
    <Frame title={already ? `You're connected with ${name}` : `Connect with ${name}?`} onClose={() => done("cancelled")}>
      <div className="flex flex-col items-center gap-2 px-4 py-3 text-center">
        {person && <Avatar id={id} name={person.name} />}
        <p className="text-[14px] text-muted">
          {already
            ? "You already see each other in People."
            : person?.connection === "incoming"
              ? `${name} asked to connect with you. Connecting shows you to each other in People, so you can share apps directly.`
              : `${name} gets a request. Once they accept, you'll see each other in People and can share apps directly.`}
        </p>
        {error && <p className="text-[13.5px] text-red-600">{error}</p>}
      </div>
      <div className="flex gap-2 px-2.5 pt-1">
        <button onClick={() => done(already ? "connected" : "cancelled")} className="h-11 flex-1 rounded-xl bg-surface font-semibold ring-1 ring-line">{already ? "OK" : "Cancel"}</button>
        {!already && (
          <button onClick={send} disabled={busy || !person} className="h-11 flex-1 rounded-xl bg-brand font-semibold text-white disabled:opacity-40">
            {person?.connection === "incoming" ? "Connect" : person?.connection === "requested" ? "Ask again" : "Send request"}
          </button>
        )}
      </div>
    </Frame>
  );
}
