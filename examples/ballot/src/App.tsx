import { euclid } from "@euclid/sdk";
import { useEuclid, useMembers } from "@euclid/sdk/react";
import { Navigator, PullToRefresh, Screen, Scroll, Sheet, ToastProvider, useNavigator, useToast } from "@euclid/ui";
import { Check, ChevronRight, Lock, Plus, X } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { closePoll, createPoll, deletePoll, usePolls, vote, type PollView } from "./data";

type Polls = ReturnType<typeof usePolls>;
const PollsContext = createContext<Polls | null>(null);
const usePollsContext = () => useContext(PollsContext)!;

export function App() {
  const { ready, error } = useEuclid();
  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return null;
  return (
    <ToastProvider>
      <Provider>
        <div style={{ height: "100dvh" }}>
          <Navigator title="Ballot">
            <Home />
          </Navigator>
        </div>
      </Provider>
    </ToastProvider>
  );
}

function Provider({ children }: { children: ReactNode }) {
  return <PollsContext.Provider value={usePolls()}>{children}</PollsContext.Provider>;
}

function useNames() {
  const people = useMembers();
  return (id: string) => {
    const p = people?.find((m) => m.id === id);
    return p?.isYou ? "you" : (p?.name ?? "someone");
  };
}

function ago(iso: string) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const votes = (n: number) => (n === 1 ? "1 vote" : `${n} votes`);

function Home() {
  const { polls, error, refresh } = usePollsContext();
  const nav = useNavigator();
  const [asking, setAsking] = useState(false);
  const open = polls?.filter((p) => !p.closed) ?? [];
  const closed = polls?.filter((p) => p.closed) ?? [];

  return (
    <Screen>
      <Scroll>
        <PullToRefresh onRefresh={refresh}>
          <div className="space-y-6 px-4 pt-2 pb-28">
            {error && <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
            {polls?.length === 0 && (
              <div className="pt-24 text-center">
                <p className="text-xl font-bold">No polls yet</p>
                <p className="mt-1 text-slate-500">Ask the group something.</p>
              </div>
            )}
            {open.length > 0 && <Section title="Open" polls={open} onOpen={(p) => nav.push(<PollScreen id={p.id} />, { title: "Poll" })} />}
            {closed.length > 0 && <Section title="Closed" polls={closed} onOpen={(p) => nav.push(<PollScreen id={p.id} />, { title: "Poll" })} />}
          </div>
        </PullToRefresh>
      </Scroll>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(20px,env(safe-area-inset-bottom))]">
        <button
          onClick={() => setAsking(true)}
          className="pointer-events-auto flex h-14 items-center gap-2 rounded-full bg-brand px-7 text-[17px] font-semibold text-white shadow-[0_12px_30px_-10px_#7c3aed] active:scale-[0.97]"
        >
          <Plus size={20} strokeWidth={2.6} /> New poll
        </button>
      </div>
      <NewPoll open={asking} onClose={() => setAsking(false)} />
    </Screen>
  );
}

function Section({ title, polls, onOpen }: { title: string; polls: PollView[]; onOpen: (p: PollView) => void }) {
  const name = useNames();
  return (
    <section>
      <h2 className="px-1 pb-2 text-[13px] font-semibold text-slate-500">{title}</h2>
      <ul className="overflow-hidden rounded-[20px] bg-white">
        {polls.map((p) => (
          <li key={p.id} className="border-b border-black/5 last:border-0">
            <button onClick={() => onOpen(p)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50">
              <div className="min-w-0 flex-1">
                <p className="text-[16.5px] leading-snug font-semibold">{p.question}</p>
                <p className="mt-0.5 text-[13.5px] text-slate-500">
                  {p.closed ? votes(p.voters) : p.myChoice !== null ? `You voted · ${votes(p.voters)}` : <span className="font-semibold text-brand">Vote</span>}
                  {" · "}
                  {name(p.askedBy) === "you" ? "asked by you" : `asked by ${name(p.askedBy)}`}
                </p>
              </div>
              <ChevronRight size={18} className="shrink-0 text-slate-300" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PollScreen({ id }: { id: string }) {
  const { polls, replace, remove } = usePollsContext();
  const nav = useNavigator();
  const toast = useToast();
  const name = useNames();
  const [busy, setBusy] = useState<number | null>(null);
  const poll = polls?.find((p) => p.id === id);
  if (!poll) return <div className="p-6 text-slate-500">This poll was deleted.</div>;
  const total = poll.results?.reduce((a, b) => a + b, 0) ?? 0;
  const top = poll.results ? Math.max(...poll.results) : 0;

  const choose = async (i: number) => {
    if (poll.closed || busy !== null || poll.myChoice === i) return;
    euclid.haptics.selection();
    setBusy(i);
    try {
      replace(await vote(poll.id, i));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const close = async () => {
    try {
      replace(await closePoll(poll.id));
      euclid.haptics.notification("success");
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const del = async () => {
    const answer = await euclid.ui.dialog({
      title: "Delete this poll?",
      message: "Its votes are deleted too.",
      buttons: [
        { id: "cancel", label: "Cancel", style: "cancel" },
        { id: "delete", label: "Delete", style: "destructive" },
      ],
    });
    if (answer !== "delete") return;
    try {
      await deletePoll(poll.id);
      nav.pop();
      remove(poll.id);
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <Screen className="px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))]">
      <p className="text-[13.5px] text-slate-500">
        Asked by {name(poll.askedBy)} · {ago(poll.createdAt)}
      </p>
      <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight">{poll.question}</h1>

      <Scroll className="mt-5">
        <div className="space-y-2.5">
          {poll.options.map((option, i) => {
            const count = poll.results?.[i] ?? 0;
            const pct = total ? Math.round((count / total) * 100) : 0;
            const mine = poll.myChoice === i;
            const leading = poll.results !== null && count === top && top > 0;
            return (
              <button
                key={i}
                onClick={() => choose(i)}
                disabled={poll.closed}
                className={`relative flex min-h-[58px] w-full items-center gap-3 overflow-hidden rounded-[18px] bg-white px-4 text-left transition active:scale-[0.99] ${mine ? "ring-2 ring-brand" : ""}`}
              >
                {poll.results && (
                  <span
                    className={`absolute inset-y-0 left-0 transition-[width] duration-700 ease-out ${leading ? "bg-brand/15" : "bg-slate-100"}`}
                    style={{ width: `${pct}%` }}
                  />
                )}
                <span className="relative flex-1 text-[17px] font-medium">{option}</span>
                {busy === i && <span className="relative size-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />}
                {mine && busy === null && <Check size={18} strokeWidth={3} className="relative text-brand" />}
                {poll.results && <span className="relative w-11 text-right text-[15px] font-semibold tabular-nums text-slate-600">{pct}%</span>}
              </button>
            );
          })}
        </div>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[13.5px] text-slate-500">
          <Lock size={13} />
          {poll.results === null ? "Vote to see the results. Nobody can see who voted for what." : `${votes(poll.voters)} · nobody can see who voted for what`}
        </p>
      </Scroll>

      {poll.canManage && (
        <div className="flex gap-2.5 pt-3">
          {!poll.closed && (
            <button onClick={close} className="h-12 flex-1 rounded-2xl bg-white font-semibold active:bg-slate-50">
              Close poll
            </button>
          )}
          <button onClick={del} className="h-12 flex-1 rounded-2xl bg-white font-semibold text-red-600 active:bg-slate-50">
            Delete
          </button>
        </div>
      )}
    </Screen>
  );
}

function NewPoll({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { add } = usePollsContext();
  const toast = useToast();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = question.trim() && filled.length >= 2;

  const ask = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      add(await createPoll(question, filled));
      euclid.haptics.notification("success");
      setQuestion("");
      setOptions(["", ""]);
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} detents={[0.92]} label="New poll">
      <div className="flex h-full flex-col px-5 pt-2 pb-6">
        <div className="flex items-center justify-between pb-4">
          <button onClick={onClose} className="text-[17px] text-slate-500">Cancel</button>
          <p className="text-[17px] font-semibold">New poll</p>
          <button onClick={ask} disabled={!ready || busy} className="text-[17px] font-semibold text-brand disabled:opacity-30">
            {busy ? "Asking…" : "Ask"}
          </button>
        </div>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={200}
          rows={2}
          placeholder="What should we ask?"
          className="w-full resize-none rounded-2xl bg-slate-100 px-4 py-3 text-[19px] font-semibold outline-none placeholder:text-slate-400"
        />
        <div className="mt-4 space-y-2">
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={o}
                maxLength={80}
                onChange={(e) => setOptions((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder={`Option ${i + 1}`}
                className="h-12 min-w-0 flex-1 rounded-2xl bg-slate-100 px-4 text-[17px] outline-none placeholder:text-slate-400"
              />
              {options.length > 2 && (
                <button aria-label="Remove option" onClick={() => setOptions((all) => all.filter((_, j) => j !== i))} className="grid size-10 place-items-center text-slate-400">
                  <X size={18} />
                </button>
              )}
            </div>
          ))}
        </div>
        {options.length < 6 && (
          <button onClick={() => setOptions((all) => [...all, ""])} className="mt-3 flex items-center gap-1.5 self-start px-1 text-[16px] font-semibold text-brand">
            <Plus size={17} strokeWidth={2.6} /> Add option
          </button>
        )}
      </div>
    </Sheet>
  );
}
