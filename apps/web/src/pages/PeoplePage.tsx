// People (ADR-036): your friends on Lineform, whatever is waiting on you from people, and people you may know from
// sharing apps. There's no search: you add someone with your link or QR code, or from an app you share.
import { Check, Copy, UserPlus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { renderSVG } from "uqr";
import { api, type ConnectionRequest, type Friends, type Introduction, type JoinRequest, type Person } from "../api";
import { AppIcon, Avatar, Notice, Spinner } from "../components";
import { Invitations } from "../invitations";
import { Frame } from "../people-sheet";
import { Link, navigate } from "../router";
import { useWorkspace, Workspace } from "../shell";

const strong = "h-9 rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50";
const quiet = "h-9 rounded-[10px] px-2.5 text-[13px] font-semibold text-muted transition hover:text-ink";

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="mb-2 text-[13px] font-semibold text-muted">{title}</h2>}
      <ul className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">{children}</ul>
    </section>
  );
}

function Row({ person, note, children }: { person: Pick<Person, "id" | "name"> & { picture?: string | null }; note?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3.5 first:border-0">
      <Avatar person={person} size={40} />
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate font-bold">{person.name}</p>
        {note && <p className="truncate text-[12.5px] text-muted">{note}</p>}
      </div>
      <div className="flex items-center gap-1">{children}</div>
    </li>
  );
}

export function People() {
  const { account, setAccount, friends: known, invitations, reload } = useWorkspace();
  const [people, setPeople] = useState<Friends | null>(known);
  const [connecting, setConnecting] = useState<ConnectionRequest[]>([]);
  const [outgoing, setOutgoing] = useState<ConnectionRequest[]>([]);
  const [joins, setJoins] = useState<JoinRequest[]>([]);
  const [introduced, setIntroduced] = useState<Introduction[]>([]);
  const [blocked, setBlocked] = useState<{ id: string; name: string }[]>([]);
  const [code, setCode] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    Promise.all([
      api.friends().then(setPeople),
      api.connectionRequests().then((r) => (setConnecting(r.incoming), setOutgoing(r.outgoing))),
      api.joinRequests().then((r) => setJoins(r.requests)),
      api.introductions().then((r) => setIntroduced(r.introductions)),
      api.blocked().then((r) => setBlocked(r.blocked)),
    ]).catch((e: Error) => setError(e.message));
  // New friends stay marked on this visit; the next one starts clean.
  useEffect(() => void load().then(() => api.seenFriends().catch(() => {})), []);
  const run = (work: Promise<unknown>) => {
    setError(null);
    return work.catch((e: Error) => setError(e.message)).then(load).then(reload);
  };
  const showApps = (on: boolean) => run(api.updateMe({ showApps: on }).then(setAccount));

  return (
    <Workspace>
      <div className="mx-auto max-w-[860px] space-y-6 px-5 py-7 sm:px-9">
        <div className="flex items-center gap-3">
          <h1 className="flex-1 text-[28px] font-extrabold tracking-[-0.03em]">People</h1>
          <Link to="/people/me" className={`${quiet} grid place-items-center`}>Your profile</Link>
          <button onClick={() => setAdding(true)} className={`${strong} flex items-center gap-1.5`}><UserPlus className="size-4" /> Add a friend</button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}

        {account.showApps === null && (
          <div className="flex flex-wrap items-center gap-3 rounded-[20px] bg-tile p-5 ring-1 ring-line">
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-bold">Show your apps on your profile?</p>
              <p className="text-[13.5px] text-muted">Friends would see which apps you use, never what's in them. You can hide any of them.</p>
            </div>
            <button onClick={() => showApps(true)} className={strong}>Show them</button>
            <Link to="/account" className={`${quiet} grid place-items-center`}>Choose</Link>
            <button onClick={() => showApps(false)} className={quiet}>Keep hidden</button>
          </div>
        )}

        <Invitations />
        {!!people?.incoming.length && (
          <Section title="Friend requests">
            {people.incoming.map((r) => (
              <Row key={r.id} person={r}>
                <button onClick={() => run(api.acceptFriend(r.id))} className={strong}>Accept</button>
                <button onClick={() => run(api.dropFriendRequest(r.id))} className={quiet}>Decline</button>
              </Row>
            ))}
          </Section>
        )}
        {(!!people?.asks.length || joins.length > 0) && (
          <Section title="Asking for an app">
            {people?.asks.map((r) => (
              <Row key={r.askId} person={r} note={`Wants ${r.app.name}`}>
                <button onClick={() => run(api.answerAsk(r.askId, true))} className={strong}>Share</button>
                <button onClick={() => run(api.answerAsk(r.askId, false))} className={quiet}>Not now</button>
              </Row>
            ))}
            {joins.map((r) => (
              <Row key={r.id} person={r} note={`Asked to join ${r.space ? `${r.space} in ${r.app}` : r.app}`}>
                <button onClick={() => run(api.answerJoinRequest(r.appId, r.id, true))} className={strong}>Let in</button>
                <button onClick={() => run(api.answerJoinRequest(r.appId, r.id, false))} className={quiet}>Decline</button>
              </Row>
            ))}
          </Section>
        )}
        {connecting.length > 0 && (
          <Section title="Asking to connect in an app">
            {connecting.map((r) => (
              <Row key={r.id + r.appId} person={r} note={r.app && `To see each other's things in ${r.app}`}>
                <button onClick={() => run(api.acceptConnection(r.id, r.appId))} className={strong}>Connect</button>
                <button onClick={() => run(api.dropConnectionRequest(r.id, r.appId))} className={quiet}>Decline</button>
              </Row>
            ))}
          </Section>
        )}
        {introduced.length > 0 && (
          <Section title="Connected by an app">
            {introduced.map((i) => (
              <Row key={i.appId + i.id} person={i} note={`${i.app} connected you`}>
                <button onClick={() => run(api.seenIntroduction(i))} className={strong}>OK</button>
                <button onClick={() => run(api.disconnectIn(i.id, i.appId))} className={quiet}>Disconnect</button>
              </Row>
            ))}
          </Section>
        )}

        {!people && !error && <Spinner />}
        {people?.friends.length === 0 && (
          <div className="rounded-[20px] bg-tile p-6 text-center ring-1 ring-line">
            <p className="font-semibold">No friends here yet</p>
            <p className="mt-1 text-[14px] text-muted">Send someone your link, or show them your QR code.</p>
          </div>
        )}
        {!!people?.friends.length && (
          <Section title={`Friends · ${people.friends.length}`}>
            {people.friends.map((f) => (
              <li key={f.id} className="border-t border-line first:border-0">
                <Link to={`/people/${f.id}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-ink/[0.03]">
                  <Avatar person={f} size={40} />
                  <span className="min-w-0 flex-1 truncate font-bold">{f.name}</span>
                  {f.isNew && <span className="text-[12.5px] font-semibold text-brand">New friend</span>}
                  <span className="flex -space-x-1.5">
                    {f.apps.slice(0, 5).map((a) => (
                      <span key={a.id} title={a.name} className="rounded-[8px] ring-2 ring-tile"><AppIcon app={a} size={26} /></span>
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </Section>
        )}
        {!!people?.suggestions.length && (
          <Section title="People you may know">
            {people.suggestions.map((s) => (
              <Row key={s.id} person={s} note={s.via && `From ${s.via}`}>
                <button onClick={() => run(api.requestFriend(s.id))} className={strong}>Add friend</button>
                <button onClick={() => run(api.dropSuggestion(s.id))} className={quiet}>Remove</button>
              </Row>
            ))}
          </Section>
        )}
        {(!!people?.outgoing.length || outgoing.length > 0 || invitations.outgoing.length > 0) && (
          <Section title="Waiting on them">
            {invitations.outgoing.map((i) => (
              <Row key={i.id} person={i.to} note={`Invited to ${i.space ? `${i.space} in ${i.app.name}` : i.app.name}`}>
                <button onClick={() => run(api.cancelInvitation(i.id))} className={quiet}>Cancel</button>
              </Row>
            ))}
            {people?.outgoing.map((r) => (
              <Row key={r.id} person={r} note="Friend request">
                <button onClick={() => run(api.dropFriendRequest(r.id))} className={quiet}>Cancel</button>
              </Row>
            ))}
            {outgoing.map((r) => (
              <Row key={r.id + r.appId} person={r} note={r.app && `Connecting in ${r.app}`}>
                <button onClick={() => run(api.dropConnectionRequest(r.id, r.appId))} className={quiet}>Cancel</button>
              </Row>
            ))}
          </Section>
        )}
        {blocked.length > 0 && (
          <Section title="Blocked">
            {blocked.map((b) => (
              <Row key={b.id} person={b}>
                <button onClick={() => run(api.unblock(b.id))} className={quiet}>Unblock</button>
              </Row>
            ))}
          </Section>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) navigate(`/join/${encodeURIComponent(code.trim())}`);
          }}
          className="flex items-center gap-2 rounded-[16px] bg-tile p-2 pl-4 ring-1 ring-line"
        >
          <span className="text-[14px] font-semibold whitespace-nowrap">Have a code for an app?</span>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD-2345" aria-label="Invite code" className="h-9 min-w-0 flex-1 rounded-[10px] bg-surface px-3 font-mono text-[14px] tracking-wider uppercase outline-none focus:ring-2 focus:ring-brand/40" />
          <button disabled={!code.trim()} className={strong}>Join</button>
        </form>
      </div>
      {adding && <AddFriend onClose={() => (setAdding(false), void load())} />}
    </Workspace>
  );
}

/** Your friend link, to send or to show as a QR code. */
function AddFriend({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.makeFriendLink().then((r) => setUrl(r.url), (e: Error) => setError(e.message)), []);
  return (
    <Frame title="Add a friend" onClose={onClose}>
      <div className="space-y-3 px-2.5">
        {error && <p className="text-[13.5px] text-red-600">{error}</p>}
        {off ? (
          <p className="text-[14.5px]">Your links are off. Nobody can add you with one you've already shared.</p>
        ) : (
          <>
            <div role="img" aria-label="QR code for your friend link" className="mx-auto size-[210px] rounded-[16px] bg-white p-3 [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: url ? renderSVG(url, { border: 0 }) : "" }} />
            <p className="text-center text-[13.5px] text-muted">Whoever opens this can become your friend. It works for 7 days.</p>
            <button
              disabled={!url}
              onClick={() => navigator.clipboard.writeText(url!).then(() => setCopied(true), () => setError("Couldn't copy. The link is below."))}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-white disabled:opacity-40"
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
            </button>
            {url && <p className="rounded-xl bg-surface px-3 py-2 text-[12.5px] break-all select-text">{url}</p>}
            <button onClick={() => api.dropFriendLinks().then(() => setOff(true), (e: Error) => setError(e.message))} className="w-full text-[13px] font-semibold text-muted hover:text-ink">Turn off links I've shared</button>
          </>
        )}
      </div>
    </Frame>
  );
}
