import { NAME } from "../brand";
import { Copy, Link2, UserMinus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type App, type Invite, type Member } from "../api";
import { buttonClass, subtleButtonClass, Switch } from "../components";

const ROLE_HELP = {
  member: "Uses the app. Sees shared data and their own.",
  admin: "Also changes anything in it and manages versions and people.",
};
function expiresIn(iso: string) {
  const days = Math.round((Date.parse(iso) - Date.now()) / 86400_000);
  return days >= 1 ? `in ${days} day${days === 1 ? "" : "s"}` : "today";
}
const field = "rounded-xl border border-line bg-transparent px-3 py-2 ";

/** Who's in the app, and invite links (G2/G3). */
export function People({ app, onError }: { app: App; onError: (m: string) => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [waiting, setWaiting] = useState<{ id: string; name: string; role: string; space: string | null }[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [link, setLink] = useState<string | null>(null);
  // "connections" apps: whether you and whoever gets it see each other's things.
  const [connectOnShare, setConnectOnShare] = useState(false);
  const [connectUs, setConnectUs] = useState(true);

  const load = useCallback(async () => {
    try {
      const [m, i, p, w] = await Promise.all([api.members(app.id), api.invites(app.id), api.appPeople(app.id), api.appInvitations(app.id)]);
      setWaiting(w.invitations);
      setConnectOnShare(!!p.connectUs);
      setMembers(m.members);
      setInvites(i.invites);
    } catch (e) {
      onError((e as Error).message);
    }
  }, [app.id, onError]);
  useEffect(() => {
    load();
  }, [load]);

  const act = (fn: () => Promise<unknown>) => fn().then(load, (e: Error) => onError(e.message));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await act(() => api.addMember(app.id, email.trim(), role, connectUs));
    setEmail("");
  }

  async function makeLink() {
    try {
      const invite = await api.createInvite(app.id, role, { connectUs });
      setLink(invite.url);
      await navigator.clipboard?.writeText(invite.url).catch(() => {});
      load();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium text-muted">People</h2>
      {members.some((m) => m.name === "Someone") && <p className="text-sm text-muted">“Someone” hasn't shared their name with {app.name}.</p>}
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {members.map((m) => (
          <li key={m.accountId} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate">
              {m.name}
              <span className="ml-2 text-sm text-muted">since {new Date(m.addedAt).toLocaleDateString()}</span>
            </span>
            {m.role === "owner" ? (
              <span className="text-sm text-muted">Owner</span>
            ) : (
              <>
                <select aria-label={`Role for ${m.name}`} value={m.role} onChange={(e) => act(() => api.setRole(app.id, m.accountId, e.target.value as "admin" | "member"))} className={`${field} py-1 text-sm`}>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <button aria-label={`Remove ${m.name}`} className={subtleButtonClass} onClick={() => window.confirm(`Remove ${m.name} from ${app.name}?`) && act(() => api.removeMember(app.id, m.accountId))}>
                  <UserMinus className="size-4" />
                </button>
              </>
            )}
          </li>
        ))}
        {waiting.map((w) => (
          <li key={w.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-muted">
            <span className="min-w-0 flex-1 truncate">{w.name}</span>
            <span className="text-sm">Invited{w.space ? ` to ${w.space}` : w.role === "admin" ? " as an admin" : ""}</span>
            <button aria-label={`Cancel ${w.name}'s invitation`} className={subtleButtonClass} onClick={() => act(() => api.cancelInvitation(w.id))}>
              Cancel
            </button>
          </li>
        ))}
      </ul>

      <div className="space-y-3 rounded-2xl border border-line p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Invite as</span>
          <select aria-label="Role for new people" value={role} onChange={(e) => setRole(e.target.value as "admin" | "member")} className={`${field} py-1 text-sm`}>
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
          <span className="text-xs text-muted">{ROLE_HELP[role]}</span>
        </div>
        {connectOnShare && (
          <label className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-sm">
              Share with each other
              <span className="block text-xs text-muted">{connectUs ? `You'll see each other's things in ${app.name}, unless they say no.` : `They get ${app.name}, but you won't see each other's things.`}</span>
            </span>
            <Switch checked={connectUs} onChange={(on) => (setConnectUs(on), setLink(null))} label="Share with each other" />
          </label>
        )}
        <form onSubmit={add} className="flex gap-2">
          <input type="email" placeholder={`Their email (if they're on ${NAME})`} value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} min-w-0 flex-1`} />
          <button className={buttonClass} disabled={!email.trim()}>
            Invite
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <button className={subtleButtonClass} onClick={makeLink}>
            <Link2 className="size-4" /> Create invite link
          </button>
          <span className="text-xs text-muted">Anyone with the link can join for 7 days.</span>
        </div>
        {link && (
          <div className="flex items-center gap-2 rounded-xl bg-tile p-2 text-sm">
            <code className="min-w-0 flex-1 truncate">{link}</code>
            <button className={subtleButtonClass} onClick={() => navigator.clipboard?.writeText(link)}>
              <Copy className="size-4" /> Copy
            </button>
          </div>
        )}
        {invites.length > 0 && (
          <ul className="space-y-1 text-sm">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center gap-2 text-muted">
                <span className="flex-1">
                  Link for a{i.role === "admin" ? "n admin" : " member"} · expires {expiresIn(i.expiresAt)}
                  {i.maxUses ? ` · ${i.uses ?? 0}/${i.maxUses} used` : ""}
                </span>
                <button className="underline" onClick={() => act(() => api.revokeInvite(app.id, i.id))}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
