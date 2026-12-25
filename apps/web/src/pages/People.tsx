import { Copy, Link2, UserMinus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type App, type Invite, type Member } from "../api";
import { buttonClass, subtleButtonClass } from "../components";

const ROLE_HELP = {
  member: "Uses the app. Sees shared data and their own.",
  admin: "Also changes anything in it and manages versions and people.",
};
function expiresIn(iso: string) {
  const days = Math.round((Date.parse(iso) - Date.now()) / 86400_000);
  return days >= 1 ? `in ${days} day${days === 1 ? "" : "s"}` : "today";
}
const field = "rounded-xl border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700";

/** Who's in the app, and invite links (G2/G3). */
export function People({ app, onError }: { app: App; onError: (m: string) => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [link, setLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([api.members(app.id), api.invites(app.id)]);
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
    await act(() => api.addMember(app.id, email.trim(), role));
    setEmail("");
  }

  async function makeLink() {
    try {
      const invite = await api.createInvite(app.id, role);
      setLink(invite.url);
      await navigator.clipboard?.writeText(invite.url).catch(() => {});
      load();
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <section className="space-y-4">
      <h2 className="text-sm font-medium text-slate-500">People</h2>
      <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {members.map((m) => (
          <li key={m.accountId} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate">
              {m.displayName ?? m.email}
              {m.displayName && <span className="ml-2 text-sm text-slate-500">{m.email}</span>}
            </span>
            {m.role === "owner" ? (
              <span className="text-sm text-slate-500">Owner</span>
            ) : (
              <>
                <select aria-label={`Role for ${m.email}`} value={m.role} onChange={(e) => act(() => api.setRole(app.id, m.accountId, e.target.value as "admin" | "member"))} className={`${field} py-1 text-sm`}>
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <button aria-label={`Remove ${m.email}`} className={subtleButtonClass} onClick={() => window.confirm(`Remove ${m.email} from ${app.name}?`) && act(() => api.removeMember(app.id, m.accountId))}>
                  <UserMinus className="size-4" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      <div className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Add as</span>
          <select aria-label="Role for new people" value={role} onChange={(e) => setRole(e.target.value as "admin" | "member")} className={`${field} py-1 text-sm`}>
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
          <span className="text-xs text-slate-500">{ROLE_HELP[role]}</span>
        </div>
        <form onSubmit={add} className="flex gap-2">
          <input type="email" placeholder="Their email (if they're on Euclid)" value={email} onChange={(e) => setEmail(e.target.value)} className={`${field} min-w-0 flex-1`} />
          <button className={buttonClass} disabled={!email.trim()}>
            Add
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <button className={subtleButtonClass} onClick={makeLink}>
            <Link2 className="size-4" /> Create invite link
          </button>
          <span className="text-xs text-slate-500">Anyone with the link can join for 7 days.</span>
        </div>
        {link && (
          <div className="flex items-center gap-2 rounded-xl bg-slate-100 p-2 text-sm dark:bg-slate-900">
            <code className="min-w-0 flex-1 truncate">{link}</code>
            <button className={subtleButtonClass} onClick={() => navigator.clipboard?.writeText(link)}>
              <Copy className="size-4" /> Copy
            </button>
          </div>
        )}
        {invites.length > 0 && (
          <ul className="space-y-1 text-sm">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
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
