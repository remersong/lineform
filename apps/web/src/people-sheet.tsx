// The shell's people screens for a running app (ADR-034): the drop-in people screen, pick people, add people, ask to
// share. The app asks over the bridge (with its own wording, in its own color); the person decides here, in the
// shell's own UI, and the app learns only the result. Apps with their own screens act through `act`, which does it
// right away and tells the person with a notice.
import type { ConnectReply, PickedPerson, ReportReply, SheetText } from "@lineform/bridge";
import { Check, Copy, Ellipsis, Link2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { renderSVG } from "uqr";
import { api, type App, type AppPerson, type Connection, type Introduction, type ReportReason } from "./api";
import { NAME } from "./brand";
import { Avatar, Switch } from "./components";
import { Link } from "./router";
import { appColor } from "./icon";

type Request =
  | { kind: "pick"; options: { title?: string; multiple?: boolean; include?: "members" | "connections" }; resolve: (p: PickedPerson[]) => void }
  | { kind: "invite"; text?: SheetText; resolve: (added: number) => void }
  | { kind: "connect"; id: string; text?: SheetText; resolve: (s: ConnectReply["status"]) => void }
  | { kind: "manage"; text?: SheetText; resolve: (changed: boolean) => void }
  | { kind: "report"; id: string; item?: { collection: string; id: string }; resolve: (r: ReportReply) => void }
  | { kind: "introduced"; people: Introduction[]; resolve: () => void };

/** Returns the sheet to render and the handlers for hostBridge's `people` option. `notice` shows a short message. */
export function usePeopleSheet(app: App | null, space: { id: string; name: string } | undefined, notice: (text: string) => void) {
  const [request, setRequest] = useState<Request | null>(null);
  const appRef = useRef(app);
  appRef.current = app;
  const noticeRef = useRef(notice);
  noticeRef.current = notice;
  const handlers = {
    pick: useCallback((options: Extract<Request, { kind: "pick" }>["options"]) => new Promise<PickedPerson[]>((resolve) => setRequest({ kind: "pick", options, resolve })), []),
    invite: useCallback((text?: SheetText) => new Promise<number>((resolve) => setRequest({ kind: "invite", text, resolve })), []),
    connect: useCallback((id: string, text?: SheetText) => new Promise<ConnectReply["status"]>((resolve) => setRequest({ kind: "connect", id, text, resolve })), []),
    open: useCallback((text?: SheetText) => new Promise<boolean>((resolve) => setRequest({ kind: "manage", text, resolve })), []),
    report: useCallback((id: string, item?: { collection: string; id: string }) => new Promise<ReportReply>((resolve) => setRequest({ kind: "report", id, item, resolve })), []),
    act: useCallback(async (kind: "request" | "accept" | "decline" | "disconnect", id: string) => {
      const app = appRef.current!;
      const name = (await api.appPeople(app.id).catch(() => null))?.people.find((p) => p.id === id)?.name ?? "them";
      const out = await doAct(app.id, kind, id);
      noticeRef.current(
        kind === "decline" ? `Declined ${name}` : kind === "disconnect" ? `Stopped sharing with ${name} in ${app.name}` : out.status === "connected" ? `Sharing with ${name} in ${app.name}` : `Asked ${name} to share`,
      );
      return out;
    }, []),
  };
  const close = () => setRequest(null);
  /** Tells the person about anyone the app's server connected them with. Waits its turn if another sheet is open. */
  const checkIntroductions = useCallback(async () => {
    const appId = appRef.current?.id;
    const mine = (await api.introductions().catch(() => null))?.introductions.filter((i) => i.appId === appId) ?? [];
    if (mine.length) setRequest((r) => r ?? { kind: "introduced", people: mine, resolve: () => {} });
  }, []);
  const sheet = request && app ? <PeopleSheet app={app} space={space} request={request} setRequest={setRequest} close={close} /> : null;
  return { sheet, handlers, checkIntroductions };
}

async function doAct(appId: string, kind: "request" | "accept" | "decline" | "disconnect", id: string): Promise<{ status?: string; ok?: boolean }> {
  if (kind === "request") return api.requestConnection(id, appId);
  if (kind === "accept") return api.acceptConnection(id, appId);
  if (kind === "decline") return api.dropConnectionRequest(id, appId).then(() => ({ ok: true }));
  return api.disconnectIn(id, appId).then(() => ({ ok: true }));
}

export function Frame({ title, message, accent, onClose, children }: { title: string; message?: string; accent?: string | null; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-label={title}
        style={{ "--accent": accent ?? "var(--color-brand)" } as React.CSSProperties}
        className="flex max-h-[80vh] w-full max-w-[420px] flex-col overflow-hidden rounded-[24px] bg-menu shadow-2xl ring-1 ring-line"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-5 pt-4 pb-2">
          <h2 className="flex-1 text-[18px] font-extrabold tracking-tight">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink">
            <X className="size-[18px]" />
          </button>
        </div>
        {message && <p className="px-5 pb-2 text-[13.5px] text-muted">{message}</p>}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">{children}</div>
      </div>
    </div>
  );
}

type SpaceRef = { id: string; name: string } | undefined;

function PeopleSheet({ app, space, request, setRequest, close }: { app: App; space: SpaceRef; request: Request; setRequest: (r: Request) => void; close: () => void }) {
  const [people, setPeople] = useState<AppPerson[] | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [canInvite, setCanInvite] = useState(false);
  const [sharerChooses, setSharerChooses] = useState(false);
  // Whether connecting means something in this app ("connections" apps), and so whether sharing it can connect people.
  const [connecting, setConnecting] = useState({ offer: false, onShare: false });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.appPeople(app.id, space?.id).then((r) => (setPeople(r.people), setCanInvite(r.canInvite), setSharerChooses(!!r.sharerChooses), setConnecting({ offer: r.connections !== false, onShare: !!r.connectUs })), (e: Error) => setError(e.message));
    if (request.kind === "pick" || request.kind === "invite") api.connections().then((r) => setConnections(r.connections), () => {});
  }, [app.id, space?.id, request.kind]);
  const inApp = new Set(people?.map((p) => p.id));
  const outside = connections.filter((c) => !inApp.has(c.id));

  if (request.kind === "manage")
    return (
      <ManageSheet
        app={app}
        space={space}
        text={request.text}
        people={people}
        canInvite={canInvite}
        connecting={connecting.offer}
        error={error}
        reload={() => api.appPeople(app.id, space?.id).then((r) => setPeople(r.people), () => {})}
        report={(id) => setRequest({ kind: "report", id, resolve: (r) => request.resolve(r.blocked) })}
        addPeople={() => setRequest({ kind: "invite", resolve: (n) => request.resolve(n > 0) })}
        done={(changed) => (request.resolve(changed), close())}
      />
    );
  if (request.kind === "report")
    return <ReportSheet app={app} space={space} id={request.id} item={request.item} name={people?.find((p) => p.id === request.id)?.name ?? "them"} done={(r) => (request.resolve(r), close())} />;
  if (request.kind === "introduced") return <IntroducedSheet app={app} people={request.people} sharing={connecting.onShare} done={() => (request.resolve(), close())} />;
  if (request.kind === "connect") return <ConnectSheet app={app} text={request.text} id={request.id} person={people?.find((p) => p.id === request.id)} error={error} done={(s) => (request.resolve(s), close())} />;
  if (request.kind === "invite") return <InviteSheet app={app} text={request.text} space={space} sharerChooses={sharerChooses} connectOnShare={connecting.onShare} outside={outside} canInvite={canInvite} error={error} done={(n) => (request.resolve(n), close())} />;
  // "connections" apps: only people they share with can be picked, since only they can be sent things.
  const sharing = connecting.onShare;
  return <PickSheet app={app} space={space} options={request.options} people={sharing && people ? people.filter((p) => p.connection === "connected") : people} sharing={sharing} outside={canInvite && !sharing && request.options.include === "connections" ? outside : []} error={error} done={(p) => (request.resolve(p), close())} />;
}

/** Who already has an unanswered invitation from you here. */
function useInvited(appId: string, space: SpaceRef) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => void api.invitations().then((r) => setIds((now) => [...now, ...r.outgoing.filter((i) => i.app.id === appId && i.space === (space?.name ?? null)).map((i) => i.to.id)]), () => {}), [appId, space?.name]);
  return [ids, (id: string) => setIds((all) => [...all, id])] as const;
}

function InviteButton({ invited, disabled, onClick }: { invited: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={invited || disabled} className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold ${invited ? "text-emerald-600" : "bg-[var(--accent)] text-white"}`}>
      {invited ? <><Check className="size-3.5" /> Invited</> : <><UserPlus className="size-3.5" /> Invite</>}
    </button>
  );
}

function PickSheet(props: {
  app: App;
  space: SpaceRef;
  options: { title?: string; multiple?: boolean };
  people: AppPerson[] | null;
  sharing: boolean;
  outside: Connection[];
  error: string | null;
  done: (picked: PickedPerson[]) => void;
}) {
  const { app, space, options, people, sharing, outside, done } = props;
  const [chosen, setChosen] = useState<PickedPerson[]>([]);
  const [error, setError] = useState(props.error);
  const [busy, setBusy] = useState(false);
  // Friends who aren't in the app are invited here; they can be picked once they've accepted.
  const [invited, setInvited] = useInvited(app.id, space);
  const invite = async (c: Connection) => {
    setBusy(true);
    await (space ? api.addToSpace(app.id, c.id, space.id) : api.addConnection(app.id, c.id)).then(() => setInvited(c.id), (e: Error) => setError(e.message));
    setBusy(false);
  };
  const tap = (p: PickedPerson) => {
    if (!options.multiple) return done([p]);
    setChosen((c) => (c.some((x) => x.id === p.id) ? c.filter((x) => x.id !== p.id) : [...c, p]));
  };
  const Row = ({ id, name, hidden, note }: { id: string; name: string; hidden?: boolean; note?: string }) => {
    const on = chosen.some((x) => x.id === id);
    return (
      <button onClick={() => tap({ id, name: hidden ? "Someone" : name })} disabled={busy} className={`flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2 text-left transition hover:bg-surface ${on ? "bg-[var(--accent)]/10" : ""}`}>
        <Avatar person={{ id, name, picture: people?.find((p) => p.id === id)?.picture }} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{name}</span>
          {note && <span className="block text-[12.5px] text-muted">{note}</span>}
        </span>
        {options.multiple && <span className={`grid size-6 place-items-center rounded-full ${on ? "bg-[var(--accent)] text-white" : "ring-2 ring-line"}`}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>}
      </button>
    );
  };
  return (
    <Frame title={options.title ?? "Choose someone"} accent={appColor(app)} onClose={() => done([])}>
      {error && <p className="px-2.5 py-2 text-[13.5px] text-red-600">{error}</p>}
      {!people && <p className="px-2.5 py-4 text-[14px] text-muted">Loading…</p>}
      {people && (
        <>
          <p className="px-2.5 pt-1 pb-1 text-[12px] font-semibold text-muted">In {app.name}</p>
          {people.filter((p) => !p.isYou).map((p) => <Row key={p.id} id={p.id} name={p.name} hidden={p.nameHidden} />)}
          {people.filter((p) => !p.isYou).length === 0 && <p className="px-2.5 py-2 text-[14px] text-muted">{sharing ? `Nobody yet. Share with people in ${app.name} first.` : "Nobody else yet."}</p>}
          {outside.length > 0 && (
            <>
              <p className="px-2.5 pt-4 pb-1 text-[12px] font-semibold text-muted">Friends not in {app.name}</p>
              {outside.map((c) => (
                <div key={c.id} className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
                  <Avatar person={c} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
                  <InviteButton invited={invited.includes(c.id)} disabled={busy} onClick={() => invite(c)} />
                </div>
              ))}
            </>
          )}
        </>
      )}
      {options.multiple && (
        <button onClick={() => done(chosen)} disabled={!chosen.length} className="mx-2.5 mt-3 h-11 w-[calc(100%-20px)] rounded-xl bg-[var(--accent)] font-semibold text-white disabled:opacity-40">
          {chosen.length ? `Choose ${chosen.length}` : "Choose"}
        </button>
      )}
    </Frame>
  );
}

function InviteSheet(props: { app: App; text?: SheetText; space: SpaceRef; sharerChooses: boolean; connectOnShare: boolean; outside: Connection[]; canInvite: boolean; error: string | null; done: (added: number) => void }) {
  const { app, text, space, sharerChooses, connectOnShare, outside, canInvite, error: loadError, done } = props;
  // Apps with "choose": ["sharer"]: whether joining connects them with everyone, or just you.
  const [connect, setConnect] = useState<"everyone" | "sharer">("everyone");
  // "connections" apps: whether whoever uses the link shares with you, both ways.
  const [connectUs, setConnectUs] = useState(true);
  const [invited, setInvited] = useInvited(app.id, space);
  const [count, setCount] = useState(0);
  const [link, setLink] = useState<{ url: string; own: boolean; code?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(loadError);
  const add = async (c: Connection) => {
    try {
      await (space ? api.addToSpace(app.id, c.id, space.id) : api.addConnection(app.id, c.id, "member", connectUs));
      setInvited(c.id);
      setCount((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // In "groups" apps a link brings people into this group, or (own) gives them the app with a group of their own.
  const makeLink = async (own = false) => {
    try {
      const where = own ? { ownSpace: true } : { spaceId: space?.id };
      const invite = await api.createInvite(app.id, "member", { ...where, code: true, ...(sharerChooses && { connect }), ...(connectOnShare && { connectUs }) });
      setLink({ url: invite.url, own, code: (invite as { code?: string }).code });
      setCopied(false);
      await navigator.clipboard.writeText(invite.url).then(() => setCopied(true), () => {});
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Frame title={text?.title ?? `Add people to ${space?.name ?? app.name}`} message={text?.message} accent={appColor(app)} onClose={() => done(count)}>
      {error && <p className="px-2.5 py-2 text-[13.5px] text-red-600">{error}</p>}
      {!canInvite && !error && <p className="px-2.5 py-2 text-[14px] text-muted">Only the people who make {app.name} can add people. Ask them.</p>}
      {canInvite && (
        <>
          {connectOnShare && (
            <label className="mx-2.5 mb-2 flex items-center gap-3 rounded-[16px] bg-surface p-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">Share with each other</span>
                <span className="block text-[12.5px] text-muted">{connectUs ? `You'll see each other's things in ${app.name}, unless they turn this off.` : `They get ${app.name}, but you won't see each other's things.`}</span>
              </span>
              <Switch checked={connectUs} onChange={(on) => (setConnectUs(on), setLink(null))} label="Share with each other" />
            </label>
          )}
          {outside.length > 0 && <p className="px-2.5 pt-1 pb-1 text-[12px] font-semibold text-muted">Friends not in {app.name}</p>}
          {outside.map((c) => (
            <div key={c.id} className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
              <Avatar person={c} />
              <span className="min-w-0 flex-1 truncate font-semibold">{c.name}</span>
              <InviteButton invited={invited.includes(c.id)} onClick={() => add(c)} />
            </div>
          ))}
          <div className="mx-2.5 mt-3 rounded-[16px] bg-surface p-3">
            <p className="flex items-center gap-1.5 text-[14px] font-semibold"><Link2 className="size-4" /> Anyone else: send a link</p>
            {sharerChooses && !link && (
              <div className="mt-2 flex items-center gap-2 text-[13px]">
                <span className="text-muted">They share with</span>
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
            {link && (
              <figure className="mt-3 flex items-center gap-3">
                <div role="img" aria-label="QR code for this link" className="size-28 shrink-0 overflow-hidden rounded-xl bg-white p-1.5" dangerouslySetInnerHTML={{ __html: renderSVG(link.url, { border: 1 }) }} />
                <figcaption className="text-[13px] text-muted">
                  With someone now? They can scan this.
                  {connectOnShare && connectUs && ` If they already have ${app.name}, you just start sharing.`}
                </figcaption>
              </figure>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {(!link || link.own) && (
                <button onClick={() => makeLink(false)} className="h-9 rounded-lg bg-tile px-3 text-[13px] font-semibold ring-1 ring-line">
                  {space ? `Link to join ${space.name}` : "Make an invite link"}
                </button>
              )}
              {space && (!link || !link.own) && (
                <button onClick={() => makeLink(true)} className="h-9 rounded-lg bg-tile px-3 text-[13px] font-semibold ring-1 ring-line">
                  Link to {app.name}, with their own group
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
      <button onClick={() => done(count)} className="mx-2.5 mt-3 h-11 w-[calc(100%-20px)] rounded-xl bg-ink font-semibold text-surface">Done</button>
    </Frame>
  );
}

function ConnectSheet(props: { app: App; text?: SheetText; id: string; person?: AppPerson; error: string | null; done: (s: ConnectReply["status"]) => void }) {
  const { app, text, id, person, error: loadError, done } = props;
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
    <Frame title={text?.title ?? (already ? `You're sharing with ${name}` : `Share with ${name}?`)} message={text?.message} accent={appColor(app)} onClose={() => done("cancelled")}>
      <div className="flex flex-col items-center gap-2 px-4 py-3 text-center">
        {person && <Avatar person={{ id, name: person.name, picture: person.picture }} />}
        <p className="text-[14px] text-muted">
          {already
            ? `You already see each other's things in ${app.name}.`
            : person?.connection === "incoming"
              ? `${name} asked to share with you. If you say yes, you'll see each other's things in ${app.name}.`
              : `${name} gets a request. Once they accept, you'll see each other's things in ${app.name}.`}
        </p>
        {error && <p className="text-[13.5px] text-red-600">{error}</p>}
      </div>
      <div className="flex gap-2 px-2.5 pt-1">
        <button onClick={() => done(already ? "connected" : "cancelled")} className="h-11 flex-1 rounded-xl bg-surface font-semibold ring-1 ring-line">{already ? "OK" : "Cancel"}</button>
        {!already && (
          <button onClick={send} disabled={busy || !person} className="h-11 flex-1 rounded-xl bg-[var(--accent)] font-semibold text-white disabled:opacity-40">
            {person?.connection === "incoming" ? "Share" : person?.connection === "requested" ? "Ask again" : "Send request"}
          </button>
        )}
      </div>
    </Frame>
  );
}

/**
 * The drop-in people screen (lineform.people.open): requests to answer, your friends, who you share with
 * (and Stop sharing), everyone else, and Add people. It acts right away; the app hears whether anything changed.
 */
function ManageSheet(props: {
  app: App;
  space: SpaceRef;
  text?: SheetText;
  people: AppPerson[] | null;
  canInvite: boolean;
  /** Whether to offer sharing with each person: apps where everyone, or a group, sees the same things have no use for it. */
  connecting: boolean;
  error: string | null;
  reload: () => void;
  addPeople: () => void;
  report: (id: string) => void;
  done: (changed: boolean) => void;
}) {
  const { app, space, text, people, canInvite, connecting, reload, addPeople, report, done } = props;
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  /** Whose "Sharing" was pressed: asks before stopping. */
  const [stopping, setStopping] = useState<string | null>(null);
  const [error, setError] = useState(props.error);
  const run = async (id: string, kind: "request" | "accept" | "decline" | "disconnect") => {
    setBusy(id);
    try {
      await doAct(app.id, kind, id);
      setChanged(true);
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const others = people?.filter((p) => !p.isYou) ?? [];
  const incoming = others.filter((p) => p.connection === "incoming");
  // Friends come first, so sharing with several is one tap each; they stay there once asked.
  const friends = connecting ? others.filter((p) => p.friend && (p.connection === "none" || p.connection === "requested")) : [];
  const sharing = connecting ? others.filter((p) => p.connection === "connected") : [];
  const suggested = connecting ? others.filter((p) => p.mutual && !p.friend) : [];
  const rest = others.filter((p) => p.connection !== "incoming" && ![friends, sharing, suggested].some((l) => l.includes(p)));
  const More = ({ p }: { p: AppPerson }) => (
    <button aria-label={`Report or block ${p.name}`} title="Report or block" onClick={() => report(p.id)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink">
      <Ellipsis className="size-4" />
    </button>
  );
  const heading = "px-2.5 pt-3 pb-1 text-[12px] font-semibold text-muted";
  const row = (p: AppPerson) => (
    <div key={p.id}>
      <div className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
        <Link to={`/people/${p.id}`} className="flex min-w-0 flex-1 items-center gap-3 hover:underline">
          <Avatar person={p} />
          <span className="truncate font-semibold">{p.name}</span>
        </Link>
        {!connecting ? null : p.connection === "connected" ? (
          <button aria-expanded={stopping === p.id} aria-label={`Sharing with ${p.name}. Stop sharing?`} onClick={() => setStopping(stopping === p.id ? null : p.id)} className="flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-muted hover:bg-surface hover:text-ink">
            <Check className="size-3.5" /> Sharing
          </button>
        ) : p.connection === "requested" ? (
          <span className="text-[13px] font-semibold text-muted">Asked</span>
        ) : (
          <button aria-label={`Share with ${p.name}`} disabled={busy === p.id} onClick={() => run(p.id, "request")} className="h-8 rounded-lg bg-[var(--accent)]/10 px-3 text-[13px] font-semibold text-[var(--accent)]">Share</button>
        )}
        <More p={p} />
      </div>
      {stopping === p.id && p.connection === "connected" && (
        <div className="mx-2.5 mb-2 rounded-[14px] bg-surface p-3">
          <p className="text-[13.5px]">You and {p.name} won't see each other's things in {app.name} any more. Anything you've sent each other stays.</p>
          <div className="mt-2 flex gap-2">
            <button disabled={busy === p.id} onClick={() => run(p.id, "disconnect")} className="h-8 rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white disabled:opacity-50">Stop sharing</button>
            <button onClick={() => setStopping(null)} className="h-8 rounded-lg px-2 text-[13px] font-semibold text-muted hover:text-ink">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
  return (
    <Frame title={text?.title ?? `People in ${space?.name ?? app.name}`} message={text?.message} accent={appColor(app)} onClose={() => done(changed)}>
      {error && <p className="px-2.5 py-2 text-[13.5px] text-red-600">{error}</p>}
      {!people && <p className="px-2.5 py-4 text-[14px] text-muted">Loading…</p>}
      {incoming.length > 0 && <p className="px-2.5 pt-1 pb-1 text-[12px] font-semibold text-muted">Asking to share with you</p>}
      {incoming.map((p) => (
        <div key={p.id} className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
          <Avatar person={p} />
          <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
          <button disabled={busy === p.id} onClick={() => run(p.id, "accept")} className="h-8 rounded-lg bg-[var(--accent)] px-3 text-[13px] font-semibold text-white">Share</button>
          <button disabled={busy === p.id} onClick={() => run(p.id, "decline")} className="h-8 rounded-lg px-2 text-[13px] font-semibold text-muted">Decline</button>
          <More p={p} />
        </div>
      ))}
      {friends.length > 0 && <p className={heading}>Your friends</p>}
      {friends.map(row)}
      {sharing.length > 0 && <p className={heading}>Sharing with</p>}
      {sharing.map(row)}
      {people && (rest.length > 0 || others.length === 0) && <p className={heading}>In {space?.name ?? app.name}</p>}
      {people && others.length === 0 && <p className="px-2.5 py-2 text-[14px] text-muted">Nobody else yet.</p>}
      {rest.map(row)}
      {suggested.length > 0 && <p className="px-2.5 pt-3 pb-1 text-[12px] font-semibold text-muted">You may know</p>}
      {suggested.map((p) => (
        <div key={p.id} className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
          <Avatar person={p} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{p.name}</span>
            <span className="block text-[12.5px] text-muted">{p.mutual === 1 ? "1 person" : `${p.mutual} people`} in common</span>
          </span>
          <button disabled={busy === p.id} onClick={() => run(p.id, "request")} className="h-8 rounded-lg bg-[var(--accent)]/10 px-3 text-[13px] font-semibold text-[var(--accent)]">Share</button>
          <More p={p} />
        </div>
      ))}
      {canInvite && (
        <button onClick={addPeople} className="mx-2.5 mt-3 flex h-11 w-[calc(100%-20px)] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] font-semibold text-white">
          <UserPlus className="size-4" /> Add people
        </button>
      )}
    </Frame>
  );
}

const REASONS: { value: ReportReason; label: string }[] = [
  { value: "harassment", label: "Harassment or threats" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "spam", label: "Spam or a scam" },
  { value: "age", label: "Not right for its age rating" },
  { value: "other", label: "Something else" },
];

/** What's wrong, in one of a few reasons and words of your own. */
function ReportFields({ busy, send, note, app = false }: { app?: boolean; busy: boolean; send: (reason: ReportReason, details?: string) => void; note: string }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  return (
    <>
      <p className="text-[14.5px] font-semibold">What's wrong?</p>
      <div role="radiogroup" aria-label="What's wrong" className="mt-2 space-y-1">
        {REASONS.filter((r) => app || r.value !== "age").map((r) => (
          <button key={r.value} role="radio" aria-checked={reason === r.value} onClick={() => setReason(r.value)} className="flex w-full items-center gap-2.5 py-1 text-left text-[14px]">
            <span className={`size-[18px] shrink-0 rounded-full ${reason === r.value ? "border-[5px] border-[var(--accent)]" : "ring-2 ring-line"}`} />
            {r.label}
          </button>
        ))}
      </div>
      <textarea value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} rows={2} aria-label="More, if you like" placeholder="More, if you like" className="mt-2 w-full resize-none rounded-xl bg-tile px-3 py-2 text-[14px] ring-1 ring-line outline-none focus:ring-2 focus:ring-[var(--accent)]" />
      <button
        disabled={!reason || busy}
        onClick={() => send(reason!, details.trim() || undefined)}
        className="mt-1.5 h-10 w-full rounded-xl bg-[var(--accent)] text-[14px] font-semibold text-white disabled:opacity-40"
      >
        Send report
      </button>
      <p className="mt-2 text-[12.5px] text-muted">
        {note}
      </p>
    </>
  );
}

/** Reporting the app itself. Only Lineform sees it. */
type AppReport = { reason: ReportReason; details?: string };
export function ReportAppSheet({ app, done, report = (body) => api.reportApp(app.id, body) }: { app: Pick<App, "id" | "name" | "icon" | "color" | "iconDesign">; done: () => void; report?: (body: AppReport) => Promise<unknown> }) {
  const [state, setState] = useState<"open" | "busy" | "sent">("open");
  const [error, setError] = useState<string | null>(null);
  const send = (reason: ReportReason, details?: string) => {
    setState("busy");
    setError(null);
    report({ reason, details }).then(() => setState("sent"), (e: Error) => (setState("open"), setError(e.message)));
  };
  return (
    <Frame title={`Report ${app.name}`} accent={appColor(app)} onClose={done}>
      <div className="space-y-3 px-2.5">
        {error && <p className="text-[13.5px] text-red-600">{error}</p>}
        <section className="rounded-[16px] bg-surface p-3.5">
          {state === "sent" ? (
            <p className="flex items-center gap-2 text-[14.5px] font-semibold"><Check className="size-4 text-emerald-600" /> Report sent. Thanks.</p>
          ) : (
            <ReportFields app busy={state === "busy"} send={send} note={`It goes to ${NAME}. The people who run ${app.name} aren't told.`} />
          )}
        </section>
        <button onClick={done} className="h-11 w-full rounded-xl bg-ink font-semibold text-surface">{state === "sent" ? "Done" : "Cancel"}</button>
      </div>
    </Frame>
  );
}

/** Reporting or blocking someone: from the people screen, from the app (lineform.people.report) about an item, or with no app, their profile. */
export function ReportSheet({ app, space, id, item, name, done }: { app: App | null; space: SpaceRef; id: string; item?: { collection: string; id: string }; name: string; done: (r: ReportReply) => void }) {
  const [reported, setReported] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, then: () => void) => {
    setBusy(true);
    setError(null);
    await fn().then(then, (e: Error) => setError(e.message));
    setBusy(false);
  };
  return (
    <Frame title={`Report or block ${name}`} accent={app && appColor(app)} onClose={() => done({ reported, blocked })}>
      <div className="space-y-3 px-2.5">
        {error && <p className="text-[13.5px] text-red-600">{error}</p>}
        <section className="rounded-[16px] bg-surface p-3.5">
          {reported ? (
            <p className="flex items-center gap-2 text-[14.5px] font-semibold"><Check className="size-4 text-emerald-600" /> Report sent. Thanks.</p>
          ) : (
            <ReportFields
              busy={busy}
              send={(reason, details) => run(() => (app ? api.report(app.id, { personId: id, reason, details, item, spaceId: space?.id }) : api.reportProfile(id, { reason, details })), () => setReported(true))}
              note={
                app
                  ? `It goes to the people who run ${app.name}, without your name${item ? " and with a copy of what you're reporting" : ""}, and to ${NAME}. If it's about one of them, only ${NAME} sees it.`
                  : `It goes to ${NAME}, with a copy of their profile. They aren't told.`
              }
            />
          )}
        </section>
        <section className="rounded-[16px] bg-surface p-3.5">
          {blocked ? (
            <p className="text-[14.5px]"><b>{name === "them" ? "They're" : `${name} is`} blocked.</b> You can undo it on your People page.</p>
          ) : (
            <>
              <button disabled={busy} onClick={() => run(() => api.block(id), () => setBlocked(true))} className="h-10 w-full rounded-xl bg-red-600 text-[14px] font-semibold text-white disabled:opacity-40">
                Block {name}
              </button>
              <p className="mt-2 text-[12.5px] text-muted">
                You won't see each other's things or be able to contact each other, in any app. They aren't told.
                {space && ` You'll both still see what's shared in ${space.name}, unless one of you leaves it.`}
              </p>
            </>
          )}
        </section>
        <button onClick={() => done({ reported, blocked })} className="h-11 w-full rounded-xl bg-ink font-semibold text-surface">{reported || blocked ? "Done" : "Cancel"}</button>
      </div>
    </Frame>
  );
}

/** The app's server introduced you to someone (ctx.people.connect): say so, and let either person undo it. */
function IntroducedSheet({ app, people, sharing, done }: { app: App; people: Introduction[]; sharing: boolean; done: () => void }) {
  const [left, setLeft] = useState(people);
  const [error, setError] = useState<string | null>(null);
  const ok = () => {
    left.forEach((p) => void api.seenIntroduction(p).catch(() => {}));
    done();
  };
  const undo = (p: Introduction) =>
    api.disconnectIn(p.id, p.appId).then(
      () => (left.length === 1 ? done() : setLeft(left.filter((x) => x.id !== p.id))),
      (e: Error) => setError(e.message),
    );
  return (
    <Frame title={left.length === 1 ? `${app.name} introduced you to ${left[0]!.name}` : `${app.name} introduced you to ${left.length} people`} message={sharing ? `You now see each other's things in ${app.name}.` : undefined} accent={appColor(app)} onClose={ok}>
      {error && <p className="px-2.5 py-2 text-[13.5px] text-red-600">{error}</p>}
      {left.map((p) => (
        <div key={p.id} className="flex items-center gap-3 rounded-[14px] px-2.5 py-2">
          <Avatar person={p} />
          <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
          <button onClick={() => undo(p)} className="h-8 rounded-lg px-2 text-[13px] font-semibold text-muted hover:text-ink">{sharing ? "Stop sharing" : "Undo"}</button>
        </div>
      ))}
      <button onClick={ok} className="mx-2.5 mt-3 h-11 w-[calc(100%-20px)] rounded-xl bg-[var(--accent)] font-semibold text-white">OK</button>
    </Frame>
  );
}
