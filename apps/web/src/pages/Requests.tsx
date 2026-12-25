// Requests: changes people asked for, across every app you're in. Anyone can ask; the people who make an app mark a
// request done or dismiss it, and you can withdraw your own.
import { useEffect, useState } from "react";
import { api, isAdmin, type AppRequest } from "../api";
import { AppIcon } from "../icon";
import { useAllApps, useWorkspace, Workspace } from "../shell";
import { relativeTime } from "../versions";
import { Panel } from "./Home";

export function Requests() {
  const { requests, reload } = useWorkspace();
  const all = useAllApps();
  const byId = new Map(all.map((a) => [a.id, a]));
  const [appId, setAppId] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<AppRequest[]>([]);
  const target = byId.get(appId) ?? all[0];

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
