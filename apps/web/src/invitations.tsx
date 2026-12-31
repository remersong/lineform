// Apps people have invited you to (ADR-037): on Home, Apps and People until you answer.
import { useState } from "react";
import { api, type AppInvitation } from "./api";
import { Notice, PrivacyLines, Switch } from "./components";
import { AppIcon } from "./icon";
import { Link } from "./router";
import { useWorkspace } from "./shell";

const strong = "grid h-9 place-items-center rounded-[10px] bg-brand px-3.5 text-[13.5px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50";
const quiet = "h-9 rounded-[10px] px-2.5 text-[13px] font-semibold text-muted transition hover:text-ink disabled:opacity-50";

export function Invitations({ className = "" }: { className?: string }) {
  const { invitations, reload } = useWorkspace();
  const [answered, setAnswered] = useState<Record<string, "accepted" | "declined">>({});
  const [kept, setKept] = useState<AppInvitation[]>([]);
  const [error, setError] = useState<string | null>(null);
  // An accepted one stays until you leave the page, as the way into the app.
  const list = [...kept, ...invitations.incoming.filter((i) => !answered[i.id])];
  if (list.length === 0 && !error) return null;

  const answer = async (i: AppInvitation, accept: boolean, connectUs: boolean) => {
    setError(null);
    try {
      await api.answerInvitation(i.id, accept, connectUs);
      setAnswered((a) => ({ ...a, [i.id]: accept ? "accepted" : "declined" }));
      if (accept) setKept((k) => [...k, i]);
    } catch (e) {
      setError((e as Error).message);
    }
    reload();
  };
  return (
    <section className={className}>
      <h2 className="mb-2 text-[13px] font-semibold text-muted">Invitations</h2>
      {error && <div className="mb-2"><Notice tone="error">{error}</Notice></div>}
      {list.length > 0 && (
        <ul className="overflow-hidden rounded-[20px] bg-tile ring-1 ring-line">
          {list.map((i) => <Row key={i.id} invitation={i} accepted={!!answered[i.id]} answer={(accept, us) => answer(i, accept, us)} />)}
        </ul>
      )}
    </section>
  );
}

function Row({ invitation: i, accepted, answer }: { invitation: AppInvitation; accepted: boolean; answer: (accept: boolean, connectUs: boolean) => Promise<void> }) {
  const [connectUs, setConnectUs] = useState(true);
  const [busy, setBusy] = useState(false);
  const go = (accept: boolean) => {
    setBusy(true);
    void answer(accept, connectUs).finally(() => setBusy(false));
  };
  const what = i.alreadyIn ? "wants to share with you" : i.space ? `invited you to ${i.space}` : i.role === "admin" ? "invited you to help run it" : "invited you";
  const older = i.ageRating !== null && i.ageRating > 13 ? ` · ${i.ageRating}+` : "";
  return (
    <li className="border-t border-line px-5 py-3.5 first:border-0">
      <div className="flex flex-wrap items-center gap-3">
        <AppIcon app={i.app} size={42} />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate font-bold">{i.app.name}</p>
          <p className="text-[13px] text-muted">
            <Link to={`/people/${i.from.id}`} className="font-semibold text-ink hover:underline">{i.from.name}</Link> {what}{older}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {accepted ? (
            <Link to={`/apps/${i.app.id}`} className={strong}>Open</Link>
          ) : (
            <>
              <button onClick={() => go(true)} disabled={busy} className={strong}>{i.alreadyIn ? "Share" : "Accept"}</button>
              <button onClick={() => go(false)} disabled={busy} className={quiet}>Decline</button>
            </>
          )}
        </div>
      </div>
      {!accepted && !i.alreadyIn && <div className="mt-3"><PrivacyLines lines={i.privacy.lines} /></div>}
      {!accepted && i.connectUs && !i.alreadyIn && (
        <label className="mt-3 flex items-center gap-3 rounded-[14px] bg-surface px-3.5 py-2.5 text-[13.5px]">
          <span className="min-w-0 flex-1">See each other's things in {i.app.name}</span>
          <Switch checked={connectUs} onChange={setConnectUs} label={`Share with ${i.from.name}`} />
        </label>
      )}
    </li>
  );
}
