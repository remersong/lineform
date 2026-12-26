import { euclid } from "@euclid/sdk";
import { useEuclid, useMembers } from "@euclid/sdk/react";
import { Navigator, PullToRefresh, Screen, Scroll, Segmented, Sheet, Toggle, ToastProvider, useNavigator, useToast } from "@euclid/ui";
import { Check, ChevronRight, Clock, EyeOff, Lock, Plus, UserPlus, Users, X } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { closePoll, createPoll, deletePoll, unvote, usePolls, vote, type PollView } from "./data";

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

// --- Little helpers ---

/** Re-renders every 30 s, for countdowns. */
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function usePeople() {
  const people = useMembers();
  const name = (id: string) => {
    const p = people?.find((m) => m.id === id);
    return p?.isYou ? "You" : (p?.name ?? "Someone");
  };
  /** For avatars: the person's own initial, even for you. */
  const initial = (id: string) => (people?.find((m) => m.id === id)?.name ?? "?").charAt(0).toUpperCase();
  return { name, initial, count: people?.length ?? 0 };
}

const votes = (n: number) => (n === 1 ? "1 vote" : `${n} votes`);

function ago(iso: string, now: number) {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function closesIn(iso: string, now: number) {
  const m = Math.max(0, Math.round((Date.parse(iso) - now) / 60000));
  if (m < 1) return "closing now";
  if (m < 60) return `closes in ${m} min`;
  if (m < 60 * 24) return `closes in ${Math.round(m / 60)} h`;
  return `closes ${new Date(iso).toLocaleDateString(undefined, { weekday: "short" })}`;
}

/** A poll's end time counts as closed on the phone too, so it flips the moment time is up. */
const isClosed = (p: PollView, now: number) => p.closed || (!!p.closesAt && Date.parse(p.closesAt) <= now);

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 11);

function Faces({ ids, max = 6 }: { ids: string[]; max?: number }) {
  const { name, initial } = usePeople();
  return (
    <span className="flex -space-x-1.5">
      {ids.slice(0, max).map((id) => (
        <span
          key={id}
          title={name(id)}
          className="grid size-6 place-items-center rounded-full text-[11px] font-bold text-white ring-2 ring-[#f6f5fb]"
          style={{ background: `hsl(${hue(id)} 55% 52%)` }}
        >
          {initial(id)}
        </span>
      ))}
      {ids.length > max && <span className="grid size-6 place-items-center rounded-full bg-slate-300 text-[10px] font-bold ring-2 ring-[#f6f5fb]">+{ids.length - max}</span>}
    </span>
  );
}

// --- Home ---

function Home() {
  const { polls, error, refresh } = usePollsContext();
  const nav = useNavigator();
  const now = useNow();
  const [asking, setAsking] = useState(false);
  const open = polls?.filter((p) => !isClosed(p, now)) ?? [];
  const closed = polls?.filter((p) => isClosed(p, now)) ?? [];
  const openPoll = (p: PollView) => nav.push(<PollScreen id={p.id} />, { title: "Poll" });

  return (
    <Screen>
      <Scroll>
        <PullToRefresh onRefresh={refresh}>
          <div className="space-y-6 px-4 pt-2 pb-28">
            <PeopleRow />
            {error && <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
            {polls?.length === 0 && (
              <div className="pt-24 text-center">
                <p className="text-xl font-bold">No polls yet</p>
                <p className="mt-1 text-slate-500">Ask the group something.</p>
              </div>
            )}
            {open.length > 0 && <Section title="Open" polls={open} now={now} onOpen={openPoll} />}
            {closed.length > 0 && <Section title="Closed" polls={closed} now={now} onOpen={openPoll} />}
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
      <NewPollSheet open={asking} onClose={() => setAsking(false)} />
    </Screen>
  );
}

// --- People: who votes here. Adding people and connecting are Lineform's own screens (euclid.people). ---

function PeopleRow() {
  const people = useMembers();
  const nav = useNavigator();
  if (!people) return null;
  return (
    <button onClick={() => nav.push(<PeopleScreen />, { title: "People" })} className="flex w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 text-left shadow-sm active:bg-slate-50">
      <Faces ids={people.map((p) => p.id)} max={5} />
      <span className="flex-1 text-[15px] font-semibold">{people.length === 1 ? "Just you so far" : `${people.length} people vote here`}</span>
      <ChevronRight size={18} className="text-slate-400" />
    </button>
  );
}

/**
 * Ballot draws its own people screen; Lineform keeps the connections. useMembers() says how you stand with each person,
 * and euclid.people.request/accept act right away (Lineform shows a short notice). Ballot is "together", so joining
 * already connects everyone; Connect shows up for anyone who removed a connection, or in a "circles" app.
 */
function PeopleScreen() {
  const people = useMembers();
  return (
    <Screen>
      <Scroll>
        <div className="space-y-4 px-4 pt-2 pb-10">
          <button
            onClick={() => euclid.people.invite({ title: "Invite people to vote", message: "They'll see every poll and can start their own." })}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-semibold text-white active:scale-[0.98]"
          >
            <UserPlus size={19} /> Add people
          </button>
          <ul className="overflow-hidden rounded-2xl bg-white shadow-sm">
            {people?.map((p) => (
              <li key={p.id} className="flex items-center gap-3 border-t border-slate-100 px-4 py-3 first:border-0">
                <span className="grid size-9 place-items-center rounded-full text-[14px] font-bold text-white" style={{ background: `hsl(${hue(p.id)} 55% 52%)` }}>
                  {p.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{p.isYou ? `${p.name} (you)` : p.name}</span>
                  <span className="block text-[13px] text-slate-500">{p.role === "owner" ? "Made this" : p.role === "admin" ? "Admin" : "Votes here"}</span>
                </span>
                {p.connection === "incoming" && (
                  <button onClick={() => euclid.people.accept(p.id)} className="h-8 rounded-full bg-brand px-3.5 text-[13px] font-semibold text-white">
                    Accept
                  </button>
                )}
                {p.connection === "none" && (
                  <button onClick={() => euclid.people.request(p.id)} className="h-8 rounded-full bg-brand/10 px-3.5 text-[13px] font-semibold text-brand">
                    Connect
                  </button>
                )}
                {p.connection === "requested" && <span className="text-[13px] font-medium text-slate-400">Asked</span>}
              </li>
            ))}
          </ul>
        </div>
      </Scroll>
    </Screen>
  );
}

function Section({ title, polls, now, onOpen }: { title: string; polls: PollView[]; now: number; onOpen: (p: PollView) => void }) {
  const { name } = usePeople();
  return (
    <section>
      <h2 className="px-1 pb-2 text-[13px] font-semibold text-slate-500">{title}</h2>
      <ul className="overflow-hidden rounded-[20px] bg-white">
        {polls.map((p) => {
          const closed = isClosed(p, now);
          const leader = p.results ? p.options[p.results.indexOf(Math.max(...p.results))] : null;
          return (
            <li key={p.id} className="border-b border-black/5 last:border-0">
              <button onClick={() => onOpen(p)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <p className="text-[16.5px] leading-snug font-semibold">{p.question}</p>
                  <p className="mt-0.5 truncate text-[13.5px] text-slate-500">
                    {!closed && p.myChoices === null ? <span className="font-semibold text-brand">Vote</span> : closed && leader && p.voters ? `${leader} won` : "You voted"}
                    {` · ${votes(p.voters)}`}
                    {!closed && p.closesAt ? ` · ${closesIn(p.closesAt, now)}` : ""}
                    {` · ${name(p.askedBy) === "You" ? "yours" : name(p.askedBy)}`}
                  </p>
                </div>
                {p.votedBy.length > 0 && <Faces ids={p.votedBy} max={3} />}
                <ChevronRight size={18} className="shrink-0 text-slate-300" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// --- One poll ---

function PollScreen({ id }: { id: string }) {
  const { polls, replace, remove } = usePollsContext();
  const nav = useNavigator();
  const toast = useToast();
  const now = useNow();
  const { name, count: members } = usePeople();
  const [busy, setBusy] = useState(false);
  const poll = polls?.find((p) => p.id === id);
  // Several-picks polls: choices are picked first, then sent with Vote.
  const [picked, setPicked] = useState<number[] | null>(null);
  if (!poll) return <div className="p-6 text-slate-500">This poll was deleted.</div>;

  const closed = isClosed(poll, now);
  const current = picked ?? poll.myChoices ?? [];
  const total = poll.voters;
  const top = poll.results ? Math.max(...poll.results) : 0;
  const dirty = picked !== null && JSON.stringify([...picked].sort()) !== JSON.stringify([...(poll.myChoices ?? [])].sort());

  const send = async (choices: number[]) => {
    setBusy(true);
    try {
      replace(choices.length ? await vote(poll.id, choices) : await unvote(poll.id));
      setPicked(null);
      euclid.haptics.notification("success");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const tap = (i: number) => {
    if (closed || busy) return;
    euclid.haptics.selection();
    if (poll.multi) setPicked(current.includes(i) ? current.filter((c) => c !== i) : [...current, i]);
    else if (poll.myChoices?.[0] !== i) void send([i]);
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

  const facts = [
    { icon: poll.named ? <Users size={13} /> : <EyeOff size={13} />, text: poll.named ? "Names shown" : "Anonymous" },
    ...(poll.multi ? [{ icon: <Check size={13} />, text: "Pick any" }] : []),
    ...(poll.closesAt && !closed ? [{ icon: <Clock size={13} />, text: closesIn(poll.closesAt, now) }] : []),
    ...(closed ? [{ icon: <Lock size={13} />, text: "Closed" }] : []),
  ];

  return (
    <Screen className="px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))]">
      <p className="text-[13.5px] text-slate-500">
        {name(poll.askedBy) === "You" ? "You asked" : `${name(poll.askedBy)} asked`} · {ago(poll.createdAt, now)}
      </p>
      <h1 className="mt-1 text-[26px] leading-tight font-bold tracking-tight">{poll.question}</h1>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[13px] font-medium text-slate-500">
        {facts.map((f) => (
          <span key={f.text} className="flex items-center gap-1">
            {f.icon}
            {f.text}
          </span>
        ))}
      </div>

      <Scroll className="mt-5">
        <div className="space-y-2.5">
          {poll.options.map((option, i) => {
            const count = poll.results?.[i] ?? 0;
            const pct = total ? Math.round((count / total) * 100) : 0;
            const chosen = current.includes(i);
            const leading = poll.results !== null && count === top && top > 0;
            const who = poll.pickedBy?.[i] ?? [];
            return (
              <button
                key={i}
                onClick={() => tap(i)}
                disabled={closed}
                className={`relative block w-full overflow-hidden rounded-[18px] bg-white px-4 py-3.5 text-left transition active:scale-[0.99] ${chosen ? "ring-2 ring-brand" : ""}`}
              >
                {poll.results && (
                  <span
                    className={`absolute inset-y-0 left-0 transition-[width] duration-700 ease-out ${leading ? "bg-brand/15" : "bg-slate-100"}`}
                    style={{ width: `${pct}%` }}
                  />
                )}
                <span className="relative flex items-center gap-3">
                  {poll.multi && (
                    <span className={`grid size-5 shrink-0 place-items-center rounded-md border-2 ${chosen ? "border-brand bg-brand text-white" : "border-slate-300"}`}>
                      {chosen && <Check size={13} strokeWidth={3.5} />}
                    </span>
                  )}
                  <span className="flex-1 text-[17px] font-medium">{option}</span>
                  {!poll.multi && chosen && <Check size={18} strokeWidth={3} className="text-brand" />}
                  {poll.results && <span className="w-11 text-right text-[15px] font-semibold tabular-nums text-slate-600">{pct}%</span>}
                </span>
                {who.length > 0 && (
                  <span className="relative mt-2 flex items-center gap-2">
                    <Faces ids={who} />
                    <span className="truncate text-[12.5px] text-slate-500">{who.map(name).join(", ")}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {poll.multi && !closed && (dirty || (poll.myChoices && picked !== null)) && (
          <button onClick={() => send(current)} disabled={busy} className="mt-3 h-12 w-full rounded-2xl bg-brand text-[17px] font-semibold text-white active:opacity-90 disabled:opacity-50">
            {busy ? "Sending…" : current.length ? (poll.myChoices ? "Update vote" : "Vote") : "Take back my vote"}
          </button>
        )}

        <div className="mt-5 space-y-2 text-center text-[13.5px] text-slate-500">
          {poll.votedBy.length > 0 && (
            <p className="flex items-center justify-center gap-2">
              <Faces ids={poll.votedBy} />
              {members > 0 ? `${poll.votedBy.length} of ${members} voted` : votes(poll.voters)}
            </p>
          )}
          <p className="flex items-center justify-center gap-1.5">
            {poll.named ? <Users size={13} /> : <Lock size={13} />}
            {poll.results === null
              ? poll.named
                ? "Vote to see the results. Everyone will see what you picked."
                : "Vote to see the results. Nobody can see who voted for what."
              : poll.named
                ? "Everyone can see what each person picked."
                : "Nobody can see who voted for what."}
          </p>
          {!closed && !poll.multi && poll.myChoices && (
            <button onClick={() => send([])} className="font-semibold text-brand">
              Take back my vote
            </button>
          )}
        </div>
      </Scroll>

      {poll.canManage && (
        <div className="flex gap-2.5 pt-3">
          {!closed && (
            <button onClick={close} className="h-12 flex-1 rounded-2xl bg-white font-semibold active:bg-slate-50">
              Close now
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

// --- Asking ---

type End = "none" | "hour" | "tonight" | "tomorrow";

function endTime(end: End): string | null {
  const d = new Date();
  if (end === "hour") return new Date(Date.now() + 3600_000).toISOString();
  if (end === "tonight") {
    d.setHours(21, 0, 0, 0);
    if (d.getTime() <= Date.now() + 15 * 60_000) d.setDate(d.getDate() + 1); // already past 9 pm: tomorrow night
    return d.toISOString();
  }
  if (end === "tomorrow") {
    d.setDate(d.getDate() + 1);
    d.setHours(12, 0, 0, 0);
    return d.toISOString();
  }
  return null;
}

function NewPollSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { add } = usePollsContext();
  const toast = useToast();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [named, setNamed] = useState(false);
  const [multi, setMulti] = useState(false);
  const [end, setEnd] = useState<End>("none");
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = question.trim() && filled.length >= 2;

  const ask = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      add(await createPoll({ question, options: filled, named, multi, closesAt: endTime(end) }));
      euclid.haptics.notification("success");
      setQuestion("");
      setOptions(["", ""]);
      setNamed(false);
      setMulti(false);
      setEnd("none");
      onClose();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} detents={[0.94]} label="New poll">
      <div className="flex h-full flex-col px-5 pt-2 pb-6">
        <div className="flex items-center justify-between pb-4">
          <button onClick={onClose} className="text-[17px] text-slate-500">
            Cancel
          </button>
          <p className="text-[17px] font-semibold">New poll</p>
          <button onClick={ask} disabled={!ready || busy} className="text-[17px] font-semibold text-brand disabled:opacity-30">
            {busy ? "Asking…" : "Ask"}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={200}
            rows={2}
            placeholder="What should we ask?"
            className="w-full resize-none rounded-2xl bg-slate-100 px-4 py-3 text-[19px] font-semibold outline-none placeholder:text-slate-400"
          />
          <div className="mt-3 space-y-2">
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
          {options.length < 8 && (
            <button onClick={() => setOptions((all) => [...all, ""])} className="mt-3 flex items-center gap-1.5 px-1 text-[16px] font-semibold text-brand">
              <Plus size={17} strokeWidth={2.6} /> Add option
            </button>
          )}

          <div className="mt-6 space-y-4">
            <Segmented
              label="Who sees what"
              value={named ? "named" : "anon"}
              onChange={(v) => setNamed(v === "named")}
              options={[
                { value: "anon", label: "Anonymous" },
                { value: "named", label: "Names shown" },
              ]}
            />
            <div className="flex items-center justify-between rounded-2xl bg-slate-100 px-4 py-3">
              <span className="text-[16px]">Allow picking several</span>
              <Toggle checked={multi} onChange={setMulti} label="Allow picking several" />
            </div>
            <div>
              <p className="px-1 pb-2 text-[13px] font-semibold text-slate-500">Ends</p>
              <Segmented
                label="Ends"
                value={end}
                onChange={setEnd}
                options={[
                  { value: "none", label: "Never" },
                  { value: "hour", label: "1 hour" },
                  { value: "tonight", label: "Tonight" },
                  { value: "tomorrow", label: "Tomorrow" },
                ]}
              />
            </div>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
