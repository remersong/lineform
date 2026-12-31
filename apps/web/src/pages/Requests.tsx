// Requests: changes people asked for, across every app you're in. Anyone can ask; the people who make an app mark a
// request done or dismiss it, and you can withdraw your own.
import { useEffect, useState } from "react";
import { api, isAdmin, type AppRequest, type Report, type ReportAction, type TakenDown } from "../api";
import { AppIcon } from "../icon";
import { useAllApps, useWorkspace, Workspace } from "../shell";
import { relativeTime } from "../versions";
import { Panel } from "./Home";

export function Requests() {
  const { requests, reports, reload } = useWorkspace();
  const all = useAllApps();
  const byId = new Map(all.map((a) => [a.id, a]));
  const [appId, setAppId] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<AppRequest[]>([]);
  const target = byId.get(appId) ?? all[0];

  // Only answered for Lineform's moderators.
  const [down, setDown] = useState<TakenDown | null>(null);
  const loadDown = () => void api.takenDown().then(setDown, () => {});
  useEffect(loadDown, [reports]);

  useEffect(() => {
    api.requests("done").then((r) => setDone(r.requests.slice(0, 10)), () => {});
  }, [requests]);

  const ask = async () => {
    if (!target || !text.trim()) return;
    setBusy(true);
    try {
      await api.createRequest(target.id, text);
      setText("");
      reload();
    } finally {
      setBusy(false);
    }
  };
  const act = async (r: AppRequest, status: "done" | "dismissed") => {
    await api.setRequestStatus(r.appId, r.id, status);
    reload();
  };

  const Row = ({ r, open }: { r: AppRequest; open: boolean }) => {
    const app = byId.get(r.appId);
    const admin = app && isAdmin(app.role);
    return (
      <div className="flex flex-wrap items-center gap-3 border-t border-line py-3 first:border-0">
        {app && <AppIcon app={app} size={32} />}
        <div className="min-w-0 flex-1">
          <p className={`text-[14.5px] font-semibold ${open ? "" : "text-muted line-through decoration-1"}`}>{r.text}</p>
          <p className="text-[12.5px] text-muted">
            {r.appName} · {r.author.isYou ? "you" : r.author.name} · {relativeTime(open ? r.createdAt : r.updatedAt)}
          </p>
        </div>
        {open && admin && (
          <button onClick={() => act(r, "done")} className="rounded-[9px] px-2.5 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand/10">
            Done
          </button>
        )}
        {open && (admin || r.author.isYou) && (
          <button onClick={() => act(r, "dismissed")} className="rounded-[9px] px-2.5 py-1.5 text-[13px] font-semibold text-muted hover:bg-ink/5 hover:text-ink">
            {admin ? "Dismiss" : "Withdraw"}
          </button>
        )}
      </div>
    );
  };

  return (
    <Workspace>
      <div className="mx-auto max-w-[860px] space-y-5 px-5 py-7 sm:px-9">
        <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">Requests</h1>
        {target && (
          <div className="flex flex-wrap gap-2 rounded-[20px] bg-tile p-3 ring-1 ring-line">
            <label className="flex h-10 items-center gap-2 rounded-[12px] bg-surface pr-2 pl-2.5">
              <AppIcon app={target} size={22} />
              <select value={target.id} onChange={(e) => setAppId(e.target.value)} aria-label="App" className="bg-transparent pr-1 text-[14px] font-semibold outline-none">
                {all.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </label>
            <input
              value={text}
              maxLength={500}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && ask()}
              aria-label="Ask for a change"
              placeholder="Ask for a change"
              className="h-10 min-w-0 flex-1 rounded-[12px] bg-surface px-3.5 text-[14.5px] outline-none placeholder:text-muted focus:ring-2 focus:ring-brand"
            />
            <button onClick={ask} disabled={!text.trim() || busy} className="h-10 rounded-[12px] bg-brand px-5 text-[14px] font-semibold text-white disabled:opacity-30">
              Ask
            </button>
          </div>
        )}
        {reports.length > 0 && (
          <Panel title="Reports">
            {reports.map((r) => <ReportRow key={r.id} r={r} moderator={!!down} reload={reload} />)}
          </Panel>
        )}
        {down && down.apps.length + down.accounts.length + down.rated.length > 0 && (
          <Panel title="Moderated">
            {[...down.apps.map((a) => ({ key: a.id, what: `${a.name}, by ${a.owner}`, at: a.at, undo: { appId: a.id } })), ...down.accounts.map((a) => ({ key: a.id, what: `${a.name}'s account${a.why === "age" ? ", under 13" : ""}`, at: a.at, undo: { accountId: a.id } })), ...down.rated.map((a) => ({ key: `${a.id}-age`, what: `${a.name}, by ${a.owner}: rated ${a.age}+`, at: null, undo: { ratedAppId: a.id } }))].map((x) => (
              <div key={x.key} className="flex items-center gap-3 border-t border-line py-3 first:border-0">
                <p className="min-w-0 flex-1 text-[14.5px] font-semibold">{x.what} <span className="font-normal text-muted">{x.at && relativeTime(x.at)}</span></p>
                <button onClick={() => api.restore(x.undo).then(loadDown)} className="rounded-[9px] px-2.5 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand/10">Put back</button>
              </div>
            ))}
          </Panel>
        )}
        {down && <AskAgeAgain />}
        {requests.length > 0 && (
          <Panel title="Open">
            {requests.map((r) => <Row key={r.id} r={r} open />)}
          </Panel>
        )}
        {done.length > 0 && (
          <Panel title="Done">
            {done.map((r) => <Row key={r.id} r={r} open={false} />)}
          </Panel>
        )}
      </div>
    </Workspace>
  );
}

/** For moderators: someone wrote to say they gave the wrong birth month (ADR-052). */
function AskAgeAgain() {
  const [email, setEmail] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  return (
    <Panel title="Wrong birth month">
      <form
        className="flex flex-wrap items-center gap-2 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          api.askAgeAgain(email.trim()).then(() => (setSaid(`${email.trim()} will be asked again.`), setEmail("")), (err: Error) => setSaid(err.message));
        }}
      >
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Their email" placeholder="Their email" className="h-10 min-w-0 flex-1 rounded-[12px] bg-surface px-3.5 text-[14.5px] outline-none placeholder:text-muted focus:ring-2 focus:ring-brand" />
        <button className="h-10 rounded-[12px] px-4 text-[14px] font-semibold text-brand hover:bg-brand/10">Ask again</button>
        {said && <p role="status" className="w-full text-[13px] text-muted">{said}</p>}
      </form>
    </Panel>
  );
}

const REASON: Record<Report["reason"], string> = { harassment: "Harassment or threats", inappropriate: "Inappropriate content", spam: "Spam or a scam", age: "Not right for its age rating", other: "Something else" };
const HANDLED: Record<Report["status"], string> = { open: "", item_removed: "The app removed the item", person_removed: "The app removed them", dismissed: "The app dismissed it", app_taken_down: "Taken down", account_closed: "Account closed", rated: "Age rating raised" };

/** One report. The app's owner and admins aren't told who sent it. */
function ReportRow({ r, moderator, reload }: { r: Report; moderator: boolean; reload: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const act = (action: ReportAction) => {
    if (action === "remove_person" && !confirm(`Remove ${r.person.name} from ${r.app?.name}? Invite links won't let them back in; you can add them again yourself.`)) return;
    if (action === "take_down_app" && !confirm(`Take down ${r.app?.name}? Nobody will be able to open it. You can undo this.`)) return;
    if (action === "close_account" && !confirm(`Close ${r.person.name}'s account? They're signed out everywhere and every app they own goes down. You can undo this.`)) return;
    api.answerReport(r.id, action).then(reload, (e: Error) => setError(e.message));
  };
  const button = "rounded-[9px] px-2.5 py-1.5 text-[13px] font-semibold";
  return (
    <div className="space-y-2 border-t border-line py-3.5 first:border-0">
      <p className="text-[14.5px] font-semibold">
        {r.aboutApp ? `${r.app?.name}, by ${r.person.name}` : `${r.person.name}${r.app ? ` in ${r.app.name}` : "'s profile"}`}: {REASON[r.reason].toLowerCase()}
      </p>
      {r.details && <p className="text-[14px]">“{r.details}”</p>}
      {r.item && (
        <pre className="max-h-40 overflow-auto rounded-xl bg-surface px-3 py-2 text-[12.5px] whitespace-pre-wrap">
          {Object.entries(r.item.data).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n")}
        </pre>
      )}
      <p className="text-[12.5px] text-muted">
        {[relativeTime(r.at), r.app && r.item && !r.aboutApp && `from ${r.item.collection}`, r.reportedBy && `sent by ${r.reportedBy}`, r.aboutMakers && !r.aboutApp && "about someone who runs the app", HANDLED[r.status]].filter(Boolean).join(" · ")}
      </p>
      {error && <p className="text-[13px] text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-1">
        {r.item && !r.aboutApp && r.status !== "item_removed" && <button onClick={() => act("remove_item")} className={`${button} text-red-600 hover:bg-red-600/10`}>{r.app ? "Remove the item" : "Clear their picture and about line"}</button>}
        {r.app && !r.aboutApp && r.status !== "person_removed" && <button onClick={() => act("remove_person")} className={`${button} text-red-600 hover:bg-red-600/10`}>Remove {r.person.name}</button>}
        {moderator && r.app && (["rate_16", "rate_18"] as const).map((a) => <button key={a} onClick={() => act(a)} className={`${button} text-ink hover:bg-ink/5`}>Rate {r.app!.name} {a.slice(5)}+</button>)}
        {moderator && r.app && <button onClick={() => act("take_down_app")} className={`${button} text-red-600 hover:bg-red-600/10`}>Take down {r.app.name}</button>}
        {moderator && <button onClick={() => act("close_account")} className={`${button} text-red-600 hover:bg-red-600/10`}>Close {r.person.name}'s account</button>}
        <button onClick={() => act("dismiss")} className={`${button} text-muted hover:bg-ink/5 hover:text-ink`}>Dismiss</button>
      </div>
    </div>
  );
}
