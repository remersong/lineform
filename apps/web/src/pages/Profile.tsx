// Profiles (ADR-036): someone's page (/people/<id>, or /people/me for yours as friends see it), and the page a friend
// link opens (/friend/<token>).
import { Ellipsis, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { api, isAdmin, type FriendStatus, type Person, type Profile as ProfileType } from "../api";
import { NAME } from "../brand";
import { AppIcon, Avatar, buttonClass, Notice, Page, Spinner } from "../components";
import { ReportSheet } from "../people-sheet";
import { Link, navigate } from "../router";
import { useAllApps, useWorkspace, Workspace } from "../shell";

const quiet = "h-9 rounded-[10px] px-3 text-[13.5px] font-semibold text-muted transition hover:bg-ink/5 hover:text-ink";
const strong = "flex h-9 items-center gap-1.5 rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50";

export function Profile({ id }: { id: string }) {
  const { invitations, reload, account } = useWorkspace();
  const mine = useAllApps();
  const [p, setP] = useState<ProfileType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<string[]>([]);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => api.profile(id).then(setP, (e: Error) => setError(e.message));
  useEffect(() => void load(), [id]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setMore(false);
    setError(null);
    await work().then(load, (e: Error) => setError(e.message));
    setBusy(false);
    reload();
  };
  const leave = (question: string, work: () => Promise<unknown>) => {
    if (confirm(question)) void work().then(() => (reload(), navigate("/people")), (e: Error) => setError(e.message));
  };
  const invited = (appId: string) => shared.includes(appId) || invitations.outgoing.some((i) => i.to.id === id && i.app.id === appId);
  const theirs = new Set(p?.apps?.filter((a) => a.get === "have").map((a) => a.id));

  return (
    <Workspace>
      <div className="mx-auto max-w-[860px] space-y-6 px-5 py-7 sm:px-9">
        <Link to="/people" className="block w-fit text-[13.5px] font-semibold text-muted hover:text-ink">← People</Link>
        {error && <Notice tone="error">{error}</Notice>}
        {!p && !error && <Spinner />}
        {p && (
          <>
            <div className="flex flex-wrap items-center gap-5">
              <Avatar person={p} size={96} />
              <div className="min-w-0 flex-1 basis-52">
                <h1 className="text-[28px] leading-tight font-extrabold tracking-[-0.03em] break-words">{p.name}</h1>
                {p.about && <p className="mt-1 text-[15px] break-words">{p.about}</p>}
                {p.friend === "requested" && <p className="mt-1 text-[13.5px] text-muted">Waiting for them to accept.</p>}
                {p.friend === "incoming" && <p className="mt-1 text-[13.5px] text-muted">Wants to be friends.</p>}
              </div>
              <div className="relative flex items-center gap-1.5">
                {p.friend === "you" && <Link to="/account" className={strong}>Edit profile</Link>}
                {p.friend === "none" && p.canAsk && (
                  <button disabled={busy} onClick={() => act(() => api.requestFriend(p.id))} className={strong}><UserPlus className="size-4" /> Add friend</button>
                )}
                {p.friend === "incoming" && (
                  <>
                    <button disabled={busy} onClick={() => act(() => api.acceptFriend(p.id))} className={strong}>Accept</button>
                    <button disabled={busy} onClick={() => act(() => api.dropFriendRequest(p.id))} className={quiet}>Decline</button>
                  </>
                )}
                {p.friend === "requested" && <button disabled={busy} onClick={() => act(() => api.dropFriendRequest(p.id))} className={quiet}>Cancel request</button>}
                {p.friend === "friends" && <button onClick={() => setSharing(!sharing)} aria-expanded={sharing} className={strong}>Share an app</button>}
                {p.friend !== "you" && (
                  <button aria-label="More" aria-expanded={more} onClick={() => setMore(!more)} className="grid size-9 place-items-center rounded-[10px] text-muted hover:bg-ink/5 hover:text-ink">
                    <Ellipsis className="size-[18px]" />
                  </button>
                )}
                {more && (
                  <div className="absolute top-11 right-0 z-10 w-52 overflow-hidden rounded-[14px] bg-menu py-1 shadow-xl ring-1 ring-line">
                    {p.friend === "friends" && (
                      <MoreRow label="Remove friend" onClick={() => leave(`Remove ${p.name} from your friends? What you share inside apps stays as it is.`, () => api.removeFriend(p.id))} />
                    )}
                    <MoreRow label="Report" onClick={() => (setMore(false), setReporting(true))} />
                    <MoreRow label="Block" danger onClick={() => leave(`Block ${p.name}? You won't see each other's things or be able to contact each other, in any app. They aren't told.`, () => api.block(p.id))} />
                  </div>
                )}
              </div>
            </div>

            {sharing && (
              <div className="flex flex-wrap gap-2 rounded-[18px] bg-tile p-4 ring-1 ring-line">
                {mine.filter((a) => isAdmin(a.role) && a.liveDeploymentId && !theirs.has(a.id)).map((a) => (
                  <button
                    key={a.id}
                    disabled={busy || invited(a.id)}
                    onClick={() => act(() => api.shareWithFriend(a.id, p.id).then(() => setShared((s) => [...s, a.id])))}
                    className="flex h-10 items-center gap-2 rounded-[12px] bg-surface pr-3.5 pl-1.5 text-[14px] font-semibold transition hover:ring-1 hover:ring-brand disabled:opacity-60"
                  >
                    <AppIcon app={a} size={28} /> {a.name} {invited(a.id) && <span className="font-medium text-muted">Invited</span>}
                  </button>
                ))}
                {!mine.some((a) => isAdmin(a.role) && a.liveDeploymentId && !theirs.has(a.id)) && <p className="text-[14px] text-muted">No other apps of yours to share.</p>}
              </div>
            )}

            {p.apps && (
              <section>
                <h2 className="mb-2 text-[13px] font-semibold text-muted">Apps</h2>
                {p.apps.length === 0 ? (
                  <p className="text-[14.5px] text-muted">
                    {p.friend !== "you" ? "No apps to show." : account.showApps === null ? "Your friends can't see your apps yet." : "You're not showing any apps."}{" "}
                    {p.friend === "you" && <Link to="/account" className="font-semibold text-brand">Choose what to show</Link>}
                  </p>
                ) : (
                  <ul className="grid gap-2.5 sm:grid-cols-2">
                    {p.apps.map((a) => (
                      <li key={a.id} className="flex items-center gap-3 rounded-[18px] bg-tile p-3 ring-1 ring-line">
                        <AppIcon app={a} size={48} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold">{a.name}</p>
                          {a.ownerName && <p className="truncate text-[12.5px] text-muted">By {a.ownerName}</p>}
                        </div>
                        {p.friend === "you" && <button disabled={busy} onClick={() => act(() => api.showOnProfile(a.id, false))} className={quiet}>Hide</button>}
                        {a.get === "have" && <Link to={`/apps/${a.id}`} className="grid h-9 place-items-center rounded-[10px] bg-ink/5 px-3.5 text-[13.5px] font-semibold">Open</Link>}
                        {a.get === "ask" && <button disabled={busy} onClick={() => act(() => api.askForApp(p.id, a.id))} className="h-9 rounded-[10px] bg-brand/10 px-3.5 text-[13.5px] font-semibold text-brand transition hover:bg-brand/15 disabled:opacity-50">Ask for it</button>}
                        {a.get === "asked" && <span className="px-2 text-[13.5px] font-semibold text-muted">Asked</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </div>
      {reporting && p && <ReportSheet app={null} space={undefined} id={p.id} name={p.name} done={(r) => (setReporting(false), r.blocked && navigate("/people"))} />}
    </Workspace>
  );
}

function MoreRow({ label, danger, onClick }: { label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`block w-full px-4 py-2 text-left text-[14px] font-medium hover:bg-ink/5 ${danger ? "text-red-600" : ""}`}>
      {label}
    </button>
  );
}

/** /friend/<token>: someone's link or QR code. Opening it does nothing until you say yes. */
export function FriendLink({ token }: { token: string }) {
  const { reload } = useWorkspace();
  const [p, setP] = useState<(Person & { friend: FriendStatus }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void api.friendLink(token).then(setP, (e: Error) => setError(e.message)), [token]);
  const add = async () => {
    setBusy(true);
    try {
      await api.useFriendLink(token);
      reload();
      navigate(`/people/${p!.id}`, { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Page title="Add a friend" back="/people">
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !p ? (
        <Spinner />
      ) : (
        <div className="mx-auto max-w-sm space-y-5 py-8 text-center">
          <div className="flex justify-center"><Avatar person={p} size={104} /></div>
          <h2 className="text-2xl font-extrabold tracking-tight">{p.name}</h2>
          {p.friend === "you" ? (
            <p className="text-muted">This is your own link. Send it to someone else.</p>
          ) : p.friend === "friends" ? (
            <Link to={`/people/${p.id}`} className={`${buttonClass} w-full justify-center py-3`}>You're friends. See their profile</Link>
          ) : (
            <>
              <button disabled={busy} onClick={add} className={`${buttonClass} w-full justify-center py-3`}>Add {p.name} as a friend</button>
              <p className="text-[13.5px] text-muted">You'll see each other's profiles. It doesn't share anything you have inside apps.</p>
              <a href={`lineform://friend/${token}`} className="block text-sm text-muted underline">Open in the {NAME} iPhone app</a>
            </>
          )}
        </div>
      )}
    </Page>
  );
}
