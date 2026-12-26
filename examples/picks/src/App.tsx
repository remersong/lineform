import { lineform, type Doc } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Screen, Scroll, Sheet, SwipeRow, ToastProvider } from "@lineform/ui";
import { Plus, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { addPick, KINDS, removePick, useCircle, usePicks, type Kind, type Pick } from "./data";

export function App() {
  const { ready, error } = useLineform();
  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return null;
  return (
    <ToastProvider>
      <Feed />
    </ToastProvider>
  );
}

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 17);
const kindOf = (k: string) => KINDS.find((x) => x.value === k) ?? KINDS[0];

// Choosing who you share with is Lineform's own screen, in Picks' words and color.
const openCircle = () =>
  lineform.people.open({ title: "Your circle", message: "Share with people to see each other's picks. Only your circle sees yours." });

function Feed() {
  const { data: picks } = usePicks();
  const { circle, waiting, notYet, nameOf } = useCircle();
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<Kind | "all">("all");
  const shown = picks?.filter((p) => filter === "all" || p.kind === filter) ?? [];

  return (
    <Screen>
      <Scroll>
        <div className="px-5 pb-28" style={{ paddingTop: "max(24px, var(--lineform-capsule-height, 0px))" }}>
          <header style={{ paddingRight: "var(--lineform-capsule-width, 0px)" }}>
            <h1 className="text-[34px] leading-none font-black tracking-tight text-[#3b1d0e]">Picks</h1>
            <p className="mt-1.5 text-[15px] text-[#3b1d0e]/60">What your circle is into.</p>
          </header>

          <button onClick={openCircle} className="mt-5 flex w-full items-center gap-3 rounded-[20px] bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(59,29,14,0.08)] active:scale-[0.99]">
            {circle.length ? (
              <span className="flex -space-x-2">
                {circle.slice(0, 5).map((p) => (
                  <span key={p.id} className="grid size-9 place-items-center rounded-full text-[14px] font-bold text-white ring-2 ring-white" style={{ background: `hsl(${hue(p.id)} 55% 48%)` }}>
                    {p.name.charAt(0).toUpperCase()}
                  </span>
                ))}
              </span>
            ) : (
              <span className="grid size-9 place-items-center rounded-full bg-brand/10 text-brand">
                <Users size={18} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-[#3b1d0e]">
                {circle.length ? `${circle.length} in your circle` : "Start your circle"}
              </span>
              <span className="block text-[13px] text-[#3b1d0e]/55">
                {waiting.length
                  ? `${waiting.length} asking to share`
                  : notYet.length
                    ? `${notYet.length} more ${notYet.length === 1 ? "person" : "people"} in Picks`
                    : "Add people to Picks"}
              </span>
            </span>
            {waiting.length > 0 && <span className="grid size-6 place-items-center rounded-full bg-brand text-[12px] font-bold text-white">{waiting.length}</span>}
          </button>

          <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
            {[{ value: "all", label: "All", emoji: "" } as const, ...KINDS].map((k) => (
              <button
                key={k.value}
                onClick={() => setFilter(k.value)}
                className={`h-9 shrink-0 rounded-full px-3.5 text-[14px] font-semibold ${filter === k.value ? "bg-[#3b1d0e] text-white" : "bg-white text-[#3b1d0e]/70"}`}
              >
                {k.emoji && <span className="mr-1">{k.emoji}</span>}
                {k.label}
              </button>
            ))}
          </div>

          {picks && shown.length === 0 && (
            <div className="mt-14 text-center">
              <p className="text-[18px] font-bold text-[#3b1d0e]">{picks.length ? "Nothing here yet" : "No picks yet"}</p>
              <p className="mx-auto mt-1 max-w-[260px] text-[14px] text-[#3b1d0e]/55">
                {circle.length ? "Add something you'd recommend." : "Add a pick, and share with people to see theirs."}
              </p>
            </div>
          )}
          <ul className="mt-4 space-y-3">
            {shown.map((p) => (
              <PickRow key={p.id} pick={p} by={nameOf(p.ownerId)} />
            ))}
          </ul>
        </div>
      </Scroll>
      <div className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center pb-[max(20px,env(safe-area-inset-bottom))]">
        <button onClick={() => setAdding(true)} className="pointer-events-auto flex h-14 items-center gap-2 rounded-full bg-brand px-7 text-[17px] font-semibold text-white shadow-[0_12px_30px_-10px_#c2410c] active:scale-[0.97]">
          <Plus size={20} strokeWidth={2.6} /> Add a pick
        </button>
      </div>
      <AddSheet open={adding} onClose={() => setAdding(false)} />
    </Screen>
  );
}

function PickRow({ pick, by }: { pick: Doc<Pick>; by: string }) {
  const k = kindOf(pick.kind);
  const row = (
    <div className="flex gap-3 rounded-[20px] bg-white p-4 shadow-[0_1px_2px_rgba(59,29,14,0.08)]">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#fbf6f1] text-[22px]">{k.emoji}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[16px] leading-snug font-bold text-[#3b1d0e]">{pick.title}</p>
        {pick.note && <p className="mt-0.5 text-[14px] text-[#3b1d0e]/70">{pick.note}</p>}
        <p className="mt-1.5 text-[12.5px] font-medium text-[#3b1d0e]/45">
          {k.label} · {by}
        </p>
      </div>
    </div>
  );
  if (by !== "You") return <li>{row}</li>;
  return (
    <li className="overflow-hidden rounded-[20px]">
      <SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: () => removePick(pick) }]}>{row}</SwipeRow>
    </li>
  );
}

function AddSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("watch");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    lineform.haptics.impact("light");
    onClose();
    await addPick({ kind, title: title.trim(), ...(note.trim() && { note: note.trim() }) });
    setTitle("");
    setNote("");
  };
  return (
    <Sheet open={open} onClose={onClose} label="Add a pick">
      <form onSubmit={save} className="px-5 pt-2 pb-8">
        <h2 className="text-[20px] font-bold">Add a pick</h2>
        <div className="mt-4 grid grid-cols-4 gap-2">
          {KINDS.map((k) => (
            <button
              type="button"
              key={k.value}
              onClick={() => setKind(k.value)}
              className={`flex flex-col items-center gap-1 rounded-2xl py-2.5 text-[13px] font-semibold ${kind === k.value ? "bg-brand text-white" : "bg-[#fbf6f1] text-[#3b1d0e]/70"}`}
            >
              <span className="text-[20px]">{k.emoji}</span>
              {k.label}
            </button>
          ))}
        </div>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is it?" className="mt-4 h-12 w-full rounded-xl bg-[#fbf6f1] px-4 text-[16px] outline-none focus:ring-2 focus:ring-brand/40" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it's good (optional)" className="mt-2 h-12 w-full rounded-xl bg-[#fbf6f1] px-4 text-[16px] outline-none focus:ring-2 focus:ring-brand/40" />
        <button disabled={!title.trim()} className="mt-4 h-12 w-full rounded-xl bg-brand font-semibold text-white disabled:opacity-40">
          Share with your circle
        </button>
      </form>
    </Sheet>
  );
}
