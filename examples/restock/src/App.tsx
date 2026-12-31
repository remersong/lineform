import { lineform, type Doc } from "@lineform/sdk";
import { useGuest, useLineform } from "@lineform/sdk/react";
import { EnterCode, Screen, Scroll, Sheet } from "@lineform/ui";
import { Check, KeyRound, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { addCleaner, addItem, byRoom, removeCleaner, removeItem, setLow, useCleaners, useItems, type Item } from "./data";

export function App() {
  const { ready, error } = useLineform();
  const guest = useGuest();
  if (error) return <p className="grid h-dvh place-items-center p-8 text-center text-[18px]">Restock didn’t open. Close it and try again.</p>;
  if (!ready) return null;
  if (guest && !guest.in)
    return (
      <div className="grid h-dvh place-items-center">
        <EnterCode name="pin" label="PIN" digits title="Hi! What’s your PIN?" message="It’s the 6 numbers you were given with this link." />
      </div>
    );
  return <Supplies guestName={guest ? (guest.name ?? "") : null} />;
}

function Supplies({ guestName }: { guestName: string | null }) {
  const isGuest = guestName !== null;
  const { data, loading } = useItems();
  // What was just tapped, until the saved list says the same.
  const [tapped, setTapped] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const [sheet, setSheet] = useState<"item" | "cleaners" | null>(null);
  useEffect(() => setTapped({}), [data]);

  const items = (data ?? []).map((i) => ({ ...i, low: tapped[i.id] ?? i.low }));
  const low = items.filter((i) => i.low).length;
  const toggle = (i: Doc<Item>) => {
    lineform.haptics.impact("medium");
    setTapped((t) => ({ ...t, [i.id]: !i.low }));
    setLow(i.id, !i.low).then(() => setFailed(false), () => (setFailed(true), setTapped(({ [i.id]: _, ...rest }) => rest)));
  };

  return (
    <Screen>
      <header className="px-5 pb-4" style={{ paddingTop: "max(22px, calc(env(safe-area-inset-top) + 10px))", paddingRight: "max(20px, var(--lineform-capsule-width, 0px))" }}>
        <h1 className="text-[32px] leading-none font-extrabold tracking-[-0.025em]">{isGuest ? `Hi${guestName ? `, ${guestName}` : ""}` : low ? `${low} to buy` : "All stocked"}</h1>
        <p className="mt-2 text-[16px] text-soft" aria-live="polite">
          {failed ? "That didn’t save. Try again." : isGuest ? "Tap anything that’s running low." : low ? "Tap one once you’ve bought it." : "Nothing is running low."}
        </p>
      </header>
      <Scroll>
        <div className="space-y-6 px-5 pb-8">
          {!loading && !items.length && <p className="rounded-2xl bg-shelf p-5 text-[17px]">{isGuest ? "There’s nothing on the list yet." : "Add what you keep in stock, like soap, bin bags or coffee."}</p>}
          {byRoom(items).map(([room, list]) => (
            <section key={room}>
              <h2 className="mb-2 text-[17px] font-bold">{room}</h2>
              <ul className="space-y-2">
                {list.map((i) => (
                  <li key={i.id} className={`flex items-stretch rounded-2xl ${i.low ? "bg-low text-lowink" : "bg-shelf"}`}>
                    <button onClick={() => toggle(i)} aria-pressed={i.low} aria-label={`${i.name}, running low`} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left active:opacity-70">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[18px] font-semibold">{i.name}</span>
                        {i.low && !isGuest && i._guest && <span className="block text-[14.5px]">{i._guest.name ?? "A guest"} said it’s low</span>}
                      </span>
                      <span className={`shrink-0 rounded-full px-3 py-1.5 text-[15px] font-bold ${i.low ? "bg-lowink text-low" : "text-soft"}`}>{i.low ? "Low" : "OK"}</span>
                    </button>
                    {!isGuest && !i.low && (
                      <button aria-label={`Delete ${i.name}`} onClick={() => void removeItem(i.id).catch(() => setFailed(true))} className="grid w-12 place-items-center text-soft active:opacity-60"><Trash2 className="size-[18px]" /></button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Scroll>
      {!isGuest && (
        <footer className="flex gap-2.5 px-5 pt-3" style={{ paddingBottom: "max(16px, calc(env(safe-area-inset-bottom) + 4px))" }}>
          <button onClick={() => setSheet("item")} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-green text-[18px] font-bold text-white active:brightness-90"><Plus className="size-5" strokeWidth={3} /> Add an item</button>
          <button onClick={() => setSheet("cleaners")} className="flex h-14 items-center gap-2 rounded-2xl bg-shelf px-5 text-[17px] font-bold active:brightness-95"><KeyRound className="size-5" /> Cleaners</button>
        </footer>
      )}
      <Sheet open={sheet === "item"} onClose={() => setSheet(null)} detents={[0.7]} label="Add an item">{sheet === "item" && <AddItem rooms={byRoom(items).map(([r]) => r)} done={() => setSheet(null)} />}</Sheet>
      <Sheet open={sheet === "cleaners"} onClose={() => setSheet(null)} detents={[0.8]} label="Cleaners">{sheet === "cleaners" && <Cleaners />}</Sheet>
    </Screen>
  );
}

const input = "h-13 w-full rounded-xl bg-shelf px-4 text-[17px]";

function AddItem({ rooms, done }: { rooms: string[]; done: () => void }) {
  const [name, setName] = useState("");
  const [room, setRoom] = useState(rooms[0] ?? "Kitchen");
  const [failed, setFailed] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !room.trim()) return;
    addItem({ name: name.trim(), room: room.trim() }).then(done, () => setFailed(true));
  };
  return (
    <form onSubmit={save} className="space-y-4 px-5 pt-2">
      <h2 className="text-[24px] font-extrabold">Add an item</h2>
      <label className="block space-y-1.5 font-semibold">What is it?<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={input} /></label>
      <label className="block space-y-1.5 font-semibold">Which room?<input value={room} maxLength={40} onChange={(e) => setRoom(e.target.value)} className={input} /></label>
      <div className="flex flex-wrap gap-2">
        {rooms.map((r) => <button type="button" key={r} onClick={() => setRoom(r)} className={`flex h-10 items-center gap-1.5 rounded-full px-4 font-semibold ${r === room ? "bg-green text-white" : "bg-shelf"}`}>{r === room && <Check className="size-4" />}{r}</button>)}
      </div>
      {failed && <p role="alert">That didn’t save. Try again.</p>}
      <button disabled={!name.trim() || !room.trim()} className="h-14 w-full rounded-2xl bg-green text-[18px] font-bold text-white disabled:opacity-40">Add</button>
    </form>
  );
}

function Cleaners() {
  const { data } = useCleaners();
  const [name, setName] = useState("");
  const [failed, setFailed] = useState(false);
  const attempt = (work: Promise<unknown>) => work.then(() => setFailed(false), () => setFailed(true));
  return (
    <div className="space-y-4 px-5 pt-2 pb-8">
      <h2 className="text-[24px] font-extrabold">Cleaners</h2>
      <p className="text-[16px] text-soft">Send each one the guest link from this app’s page in Lineform, and their PIN.</p>
      <ul className="space-y-2">
        {data?.map((c) => (
          <li key={c.id} className="flex h-14 items-center gap-3 rounded-2xl bg-shelf pl-4 text-[17px] font-semibold">
            <span className="min-w-0 flex-1 truncate">{c.name}</span>
            <span className="tabular-nums select-text">{c.pin}</span>
            <button aria-label={`Remove ${c.name}`} onClick={() => void attempt(removeCleaner(c.id))} className="grid h-full w-12 place-items-center text-soft"><Trash2 className="size-[18px]" /></button>
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void attempt(addCleaner(name.trim())).then(() => setName("")); }} className="flex gap-2">
        <input aria-label="Cleaner’s name" placeholder="Name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className={input} />
        <button disabled={!name.trim()} className="rounded-xl bg-green px-5 text-[17px] font-bold text-white disabled:opacity-40">Add</button>
      </form>
      {failed && <p role="alert">That didn’t save. Try again.</p>}
    </div>
  );
}
