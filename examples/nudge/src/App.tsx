import { lineform, type Member } from "@lineform/sdk";
import { useLineform, useMembers, useQuery } from "@lineform/sdk/react";
import { Sheet, ToastProvider, useToast } from "@lineform/ui";
import { formatDistanceToNowStrict } from "date-fns";
import { Reply } from "lucide-react";
import { useEffect, useRef, useState } from "react";

// Nudge: everyone you share this app with, and a quick way to poke them. The app is the group (people join through
// the app's invite link), so lineform.members() is "your people". Nudges are shared documents addressed to someone;
// reactions are separate documents, because in a shared collection you can only change your own.

type Nudge = { to: string; emoji: string; text: string; replyTo?: string };
type Reaction = { nudgeId: string; emoji: string };

const PICKS = [
  { emoji: "👋", text: "Hi!" },
  { emoji: "🗑️", text: "Trash night" },
  { emoji: "🍕", text: "Dinner?" },
  { emoji: "☕", text: "Coffee?" },
  { emoji: "❤️", text: "Thinking of you" },
  { emoji: "🏃", text: "On my way" },
];
const REACTIONS = ["❤️", "😂", "👍"];
const COLORS = ["#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];
const colorFor = (id: string) => COLORS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length]!;
const initials = (name: string) => name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

export function App() {
  return (
    <ToastProvider>
      <Home />
    </ToastProvider>
  );
}

function Home() {
  const { ready, error } = useLineform();
  const members = useMembers();
  const nudges = useQuery<Nudge>("nudges", { orderBy: "-createdAt", limit: 50 });
  const reactions = useQuery<Reaction>("reactions", { orderBy: "-createdAt", limit: 100 });
  const [to, setTo] = useState<{ person: Member; replyTo?: string } | null>(null);
  const toast = useToast();
  const seen = useRef<Set<string> | null>(null);

  // Stay live while open: check every 4 seconds.
  useEffect(() => {
    if (!ready) return;
    lineform.shell.setTitle("Nudge");
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        nudges.refetch();
        reactions.refetch();
      }
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const me = members?.find((m) => m.isYou);
  const byId = new Map((members ?? []).map((m) => [m.id, m]));
  const name = (id: string) => (id === me?.id ? "You" : (byId.get(id)?.name ?? "Someone who left"));

  // A buzz and a toast when someone nudges you (not for the ones already there when the app opened).
  useEffect(() => {
    if (!nudges.data || !me) return;
    if (!seen.current) {
      seen.current = new Set(nudges.data.map((n) => n.id));
      return;
    }
    for (const n of nudges.data) {
      if (seen.current.has(n.id)) continue;
      seen.current.add(n.id);
      if (n.to === me.id && n.ownerId !== me.id) {
        lineform.haptics.notification("success");
        toast(`${name(n.ownerId)} nudged you: ${n.emoji} ${n.text}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nudges.data, me?.id]);

  if (error) return <p className="p-6 text-rose">{error.message}</p>;
  if (!ready || !members) return <div className="grid h-dvh place-items-center text-muted">Loading…</div>;

  const others = members.filter((m) => !m.isYou);

  async function send(person: Member, emoji: string, text: string, replyTo?: string) {
    setTo(null);
    try {
      await lineform.data.insert<Nudge>("nudges", { to: person.id, emoji, text, ...(replyTo && { replyTo }) });
      lineform.haptics.impact("medium");
      toast(`Nudged ${person.name}`);
    } catch (e) {
      toast(`Couldn't send: ${(e as Error).message}`);
    }
  }

  async function react(nudgeId: string, emoji: string) {
    lineform.haptics.selection();
    await lineform.data.set<Reaction>("reactions", `${nudgeId}-${me!.id}`, { nudgeId, emoji }); // one reaction per person
  }

  return (
    <main className="mx-auto max-w-md px-5" style={{ paddingTop: "max(20px, var(--lineform-capsule-height, 0px))", paddingBottom: "calc(env(safe-area-inset-bottom) + 40px)" }}>
      <header className="mb-5">
        <h1 className="font-display text-[34px] leading-tight font-bold tracking-tight">Nudge</h1>
        <p className="text-[15px] text-muted">{others.length ? `You and ${others.length === 1 ? others[0]!.name : `${others.length} others`}` : "Just you so far"}</p>
      </header>

      {others.length === 0 ? (
        <Invite />
      ) : (
        <section aria-label="Your people" className="-mx-5 mb-7 flex gap-4 overflow-x-auto px-5 pb-1">
          {others.map((m) => (
            <button key={m.id} onClick={() => setTo({ person: m })} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 active:scale-95">
              <Avatar person={m} size={64} />
              <span className="w-full truncate text-center text-[13px] font-medium">{m.name}</span>
            </button>
          ))}
        </section>
      )}

      <section aria-label="Nudges" className="space-y-3">
        {nudges.data?.length === 0 && others.length > 0 && <p className="py-6 text-center text-[15px] text-muted">Tap someone above to send the first nudge.</p>}
        {nudges.data?.map((n) => {
          const forMe = n.to === me?.id && n.ownerId !== me?.id;
          const mine = n.ownerId === me?.id;
          const replies = (reactions.data ?? []).filter((r) => r.nudgeId === n.id);
          const sender = byId.get(n.ownerId);
          return (
            <article key={n.id} className={`arrive rounded-3xl p-4 ${forMe ? "bg-rose/10 ring-1 ring-rose/30" : "bg-card ring-1 ring-line"}`}>
              <div className="flex items-center gap-2.5">
                {sender && <Avatar person={sender} size={30} />}
                <p className="flex-1 truncate text-[14px]">
                  <span className="font-semibold">{name(n.ownerId)}</span>
                  <span className="text-muted"> → </span>
                  <span className={forMe ? "font-semibold text-rose" : "font-semibold"}>{name(n.to)}</span>
                </p>
                <time className="shrink-0 text-[12px] text-muted">{formatDistanceToNowStrict(new Date(n.createdAt), { addSuffix: true })}</time>
              </div>
              <p className="mt-2.5 flex items-center gap-3">
                <span className="text-[34px] leading-none">{n.emoji}</span>
                <span className="font-display text-[19px] font-semibold">{n.text}</span>
              </p>
              {(replies.length > 0 || forMe) && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {replies.map((r) => (
                    <span key={r.id} className="rounded-full bg-base px-2 py-1 text-[13px]">
                      {r.emoji} <span className="text-muted">{name(r.ownerId)}</span>
                    </span>
                  ))}
                  {forMe && (
                    <>
                      <span className="flex-1" />
                      {REACTIONS.map((e) => (
                        <button key={e} onClick={() => react(n.id, e)} aria-label={`React ${e}`} className="grid size-9 place-items-center rounded-full bg-card text-[18px] ring-1 ring-line active:scale-90">
                          {e}
                        </button>
                      ))}
                      {sender && (
                        <button onClick={() => setTo({ person: sender, replyTo: n.id })} className="flex h-9 items-center gap-1 rounded-full bg-ink px-3 text-[13px] font-semibold text-card active:scale-95">
                          <Reply className="size-3.5" /> Reply
                        </button>
                      )}
                    </>
                  )}
                  {mine && replies.length === 0 && <span className="text-[12px] text-muted">Sent</span>}
                </div>
              )}
            </article>
          );
        })}
      </section>

      <Sheet open={!!to} onClose={() => setTo(null)} label={to ? `Nudge ${to.person.name}` : "Nudge"}>
        {to && <Compose person={to.person} onSend={(emoji, text) => send(to.person, emoji, text, to.replyTo)} />}
      </Sheet>
    </main>
  );
}

function Compose({ person, onSend }: { person: Member; onSend: (emoji: string, text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="space-y-5 px-5 pb-10">
      <div className="flex items-center gap-3">
        <Avatar person={person} size={44} />
        <h2 className="font-display text-2xl font-semibold">Nudge {person.name}</h2>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {PICKS.map((p) => (
          <button key={p.text} onClick={() => onSend(p.emoji, p.text)} className="flex items-center gap-2.5 rounded-2xl bg-base px-3.5 py-3 text-left text-[15px] font-medium active:scale-[0.97] active:bg-line">
            <span className="text-[22px]">{p.emoji}</span>
            {p.text}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onSend("💬", text.trim().slice(0, 120));
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={120} placeholder="Or say something…" className="min-w-0 flex-1 rounded-2xl bg-base px-4 py-3 text-[16px] outline-none focus:ring-2 focus:ring-rose" />
        <button disabled={!text.trim()} className="rounded-2xl bg-rose px-5 font-semibold text-white disabled:opacity-40 active:scale-95">
          Send
        </button>
      </form>
    </div>
  );
}

function Invite() {
  const ios = lineform.surface === "ios";
  return (
    <div className="mb-7 rounded-3xl bg-card p-5 ring-1 ring-line">
      <p className="text-[40px] leading-none">👋</p>
      <h2 className="font-display mt-3 text-xl font-semibold">Bring someone in</h2>
      <p className="mt-1.5 text-[15px] leading-relaxed text-muted">
        Nudge is for you and the people you share it with.{" "}
        {ios ? (
          <>
            Tap <strong className="text-ink">•••</strong> at the top right, then <strong className="text-ink">Share…</strong>, and send them the link.
          </>
        ) : (
          <>Open the app page (the gear next to the title) and create an invite link under People.</>
        )}{" "}
        When they join, they show up here.
      </p>
    </div>
  );
}

function Avatar({ person, size }: { person: Member; size: number }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-semibold text-white" style={{ width: size, height: size, background: colorFor(person.id), fontSize: size * 0.38 }} aria-hidden>
      {initials(person.name)}
    </span>
  );
}
