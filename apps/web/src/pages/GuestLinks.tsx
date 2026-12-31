import { hasGuests, sharingOf } from "@lineform/contracts";
import { Check, Copy, Link2, UserMinus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type App, type Deployment, type GuestLink, type GuestPerson } from "../api";
import { buttonClass, subtleButtonClass } from "../components";
import { relativeTime } from "../versions";

const field = "rounded-xl border border-line bg-transparent px-3 py-2 ";

/** Links that open the app without an account (ADR-047), and who came by them. Only for apps that let guests do something. */
export function GuestLinks({ app, deployments, onError }: { app: App; deployments: Deployment[]; onError: (m: string) => void }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.guestLinks>> | null>(null);
  const [guests, setGuests] = useState<GuestPerson[]>([]);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [group, setGroup] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const live = deployments.find((d) => d.id === app.liveDeploymentId);
  const newest = deployments.find((d) => d.status === "ready");
  const draft = newest && newest.id !== app.liveDeploymentId && hasGuests(newest.manifest) ? newest : null;
  const grouped = sharingOf(live?.manifest).groups === "spaces";

  const load = useCallback(async () => {
    try {
      const [l, g] = await Promise.all([api.guestLinks(app.id), api.guests(app.id)]);
      setInfo(l);
      setGuests(g.guests);
    } catch (e) {
      onError((e as Error).message);
    }
  }, [app.id, onError]);
  useEffect(() => void load(), [load, app.liveDeploymentId]);
  useEffect(() => {
    if (grouped || sharingOf(draft?.manifest).groups === "spaces") api.groups(app.id).then((r) => (setGroups(r.spaces), setGroup((g) => g || (r.spaces[0]?.id ?? ""))), () => {});
  }, [grouped, draft?.id, app.id]);

  if (!info || (!info.ready && !info.links.length && !draft)) return null;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    await fn().then(load, (e: Error) => onError(e.message));
    setBusy(false);
  };
  const copy = (l: GuestLink) => navigator.clipboard.writeText(l.url).then(() => (setCopied(l.id), setTimeout(() => setCopied(null), 1500)), () => onError("Couldn't copy the link"));
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    void act(async () => {
      await api.createGuestLink(app.id, { name: name.trim(), ...(code.trim() && { code: code.trim() }), ...(grouped && { spaceId: group }) });
      setName("");
      setCode("");
    });
  };
  // Opens in the same tap, so the browser doesn't block it as a pop-up.
  const tryDraft = () => {
    const tab = window.open("", "_blank");
    void act(async () => {
      try {
        const l = await api.createGuestLink(app.id, { name: `Trying version ${draft!.number}`, deploymentId: draft!.id, ...(sharingOf(draft!.manifest).groups === "spaces" && { spaceId: group }) });
        if (tab) tab.location.href = l.url;
      } catch (err) {
        tab?.close();
        throw err;
      }
    });
  };
  const askCode = (l: GuestLink) => {
    const next = window.prompt(`A new code for “${l.name}”, or leave it empty for none. Everyone who came by this link has to come in again.`, l.code ?? "");
    if (next !== null && next.trim() !== (l.code ?? "")) void act(() => api.changeGuestLink(app.id, l.id, { code: next.trim() || null }));
  };

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-sm font-medium text-muted">Guest links</h2>
        <p className="text-sm text-muted">
          Anyone with a guest link can use {app.name} without an account, as far as the app lets guests. Links get passed on, so make one for each group of people, and turn it off when they're done.
          {info.ownDoor && ` ${app.name} also asks guests who they are before letting them in.`}
        </p>
      </div>

      {info.links.length > 0 && (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {info.links.map((l) => (
            <li key={l.id} className="space-y-1.5 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{l.name}</span>
                <button className={subtleButtonClass} onClick={() => copy(l)}>
                  {copied === l.id ? <Check className="size-4" /> : <Copy className="size-4" />} {copied === l.id ? "Copied" : "Copy link"}
                </button>
                <button className={subtleButtonClass} disabled={busy} onClick={() => window.confirm(`Turn off “${l.name}”? It stops working right away for everyone who has it. What they added stays.`) && act(() => api.removeGuestLink(app.id, l.id))}>
                  Turn off
                </button>
              </div>
              <p className="text-sm text-muted">
                {l.draft ? `Version ${l.draft}, with test data. ` : ""}
                {l.group ? `${l.group}. ` : ""}
                {l.people === 0 ? "Nobody has used it yet. " : `Used by ${l.people} ${l.people === 1 ? "person" : "people"}, last ${relativeTime(l.lastUsedAt!)}. `}
                {l.code ? <>Code: <strong className="font-semibold text-ink">{l.code}</strong> </> : null}
                {!l.draft && <button className="underline" disabled={busy} onClick={() => askCode(l)}>{l.code ? "Change code" : "Add a code"}</button>}
              </p>
            </li>
          ))}
        </ul>
      )}

      {info.ready && (
        <form onSubmit={create} className="space-y-3 rounded-2xl border border-line p-4">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Who it's for" placeholder="Who it's for, like Cleaners" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className={`${field} min-w-0 flex-[2_1_240px]`} />
            <input aria-label="Code (optional)" placeholder="Code (optional)" maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} className={`${field} min-w-0 flex-[1_1_150px]`} />
            {grouped && (
              <select aria-label="Group" value={group} onChange={(e) => setGroup(e.target.value)} className={field}>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            )}
          </div>
          <button className={buttonClass} disabled={busy || !name.trim() || (grouped && !group)}>
            <Link2 className="size-4" /> Create guest link
          </button>
        </form>
      )}

      {draft && (
        <div className="flex flex-wrap items-center gap-2">
          <button className={subtleButtonClass} disabled={busy} onClick={tryDraft}>Try version {draft.number} as a guest</button>
          <span className="text-xs text-muted">With test data. The link works for 7 days.</span>
        </div>
      )}

      {guests.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted">Guests ({guests.filter((g) => !g.removed).length})</summary>
          <ul className="mt-2 divide-y divide-line rounded-2xl border border-line">
            {guests.map((g) => (
              <li key={g.id} className={`flex flex-wrap items-center gap-2 px-4 py-2.5 ${g.removed ? "text-muted" : ""}`}>
                <span className="min-w-0 flex-1 truncate">
                  {g.name ?? "No name"}
                  <span className="ml-2 text-sm text-muted">{g.removed ? "Removed" : `${g.link}, ${relativeTime(g.lastSeenAt)}`}</span>
                </span>
                {g.removed ? (
                  <button className={subtleButtonClass} disabled={busy} onClick={() => act(() => api.restoreGuest(app.id, g.id))}>Let back in</button>
                ) : (
                  <button
                    aria-label={`Remove ${g.name ?? "this guest"}`}
                    className={subtleButtonClass}
                    disabled={busy}
                    onClick={() => window.confirm(g.known ? `Remove ${g.name ?? "this guest"}? They can't come back in until you let them.` : `Remove ${g.name ?? "this guest"}? They could open the link again as someone new. To keep them out, turn off the link or change its code.`) && act(() => api.removeGuest(app.id, g.id))}
                  >
                    <UserMinus className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
