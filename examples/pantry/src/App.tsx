import { euclid, type Doc } from "@euclid/sdk";
import { useEuclid, useMembers } from "@euclid/sdk/react";
import { Screen, Scroll, Sheet, SwipeRow, ToastProvider, useToast } from "@euclid/ui";
import { Check, ChevronDown, Home, Plus, UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { addItem, clearGot, removeItem, toggleItem, useItems, type Item } from "./data";

export function App() {
  const { ready, error } = useEuclid();
  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return null;
  return (
    <ToastProvider>
      <List />
    </ToastProvider>
  );
}

const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 3);

function List() {
  const { data: items } = useItems();
  const people = useMembers();
  const toast = useToast();
  const [text, setText] = useState("");
  const [households, setHouseholds] = useState(false);
  const toGet = items?.filter((i) => !i.got) ?? [];
  const got = items?.filter((i) => i.got) ?? [];

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const name = text.trim();
    if (!name) return;
    setText("");
    await addItem(name);
  };
  const clear = async () => {
    const res = await clearGot();
    const { cleared } = (await res.json()) as { cleared: number };
    toast(`Cleared ${cleared} ${cleared === 1 ? "item" : "items"}`);
  };

  return (
    <Screen>
      <Scroll>
        <div className="px-5 pb-16" style={{ paddingTop: "max(24px, var(--euclid-capsule-height, 0px))" }}>
          <header className="flex items-center gap-3" style={{ paddingRight: "var(--euclid-capsule-width, 0px)" }}>
            <button onClick={() => setHouseholds(true)} className="flex min-w-0 items-center gap-1.5 text-left active:opacity-60">
              <h1 className="truncate text-[30px] font-extrabold tracking-tight text-[#14321f]">{euclid.space?.name ?? "Pantry"}</h1>
              <ChevronDown size={22} strokeWidth={2.6} className="mt-1 shrink-0 text-[#15803d]" />
            </button>
          </header>
          <div className="mt-2 flex items-center gap-2">
            <button
              aria-label="People in this household"
              onClick={() => euclid.people.open({ title: `${euclid.space?.name ?? "Household"} people`, message: "Everyone here shares this list." })}
              className="flex -space-x-1.5 active:opacity-70"
            >
              {people?.map((p) => (
                <span key={p.id} title={p.name} className="grid size-7 place-items-center rounded-full text-[12px] font-bold text-white ring-2 ring-[#f4f7f2]" style={{ background: `hsl(${hue(p.id)} 50% 45%)` }}>
                  {p.name.charAt(0).toUpperCase()}
                </span>
              ))}
            </button>
            <button onClick={() => euclid.people.invite()} className="flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[13px] font-semibold text-[#15803d] shadow-sm active:scale-95">
              <UserPlus size={15} /> Add people
            </button>
          </div>

          <form onSubmit={add} className="mt-6 flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Add something to get"
              className="h-12 min-w-0 flex-1 rounded-2xl bg-white px-4 text-[16px] shadow-sm outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-[#15803d]/40"
            />
            <button aria-label="Add" className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand text-white active:scale-95">
              <Plus size={22} strokeWidth={2.6} />
            </button>
          </form>

          {items && items.length === 0 && <p className="mt-16 text-center text-slate-500">The list is empty. Add what the house needs.</p>}
          {toGet.length > 0 && <Rows items={toGet} />}
          {got.length > 0 && (
            <>
              <div className="mt-7 mb-2 flex items-center justify-between px-1">
                <h2 className="text-[13px] font-semibold text-slate-500">In the basket</h2>
                <button onClick={clear} className="text-[13px] font-semibold text-[#15803d]">
                  Clear
                </button>
              </div>
              <Rows items={got} />
            </>
          )}
        </div>
      </Scroll>
      <Households open={households} onClose={() => setHouseholds(false)} />
    </Screen>
  );
}

function Rows({ items }: { items: Doc<Item>[] }) {
  return (
    <ul className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm">
      {items.map((item) => (
        <li key={item.id} className="border-t border-slate-100 first:border-0">
          <SwipeRow actions={[{ label: "Remove", tone: "destructive", onAction: () => removeItem(item) }]}>
            <button onClick={() => toggleItem(item)} className="flex w-full items-center gap-3 bg-white px-4 py-3.5 text-left">
              <span className={`grid size-6 shrink-0 place-items-center rounded-full ${item.got ? "bg-brand text-white" : "ring-2 ring-slate-300"}`}>
                {item.got && <Check size={14} strokeWidth={3.2} />}
              </span>
              <span className={`text-[16px] ${item.got ? "text-slate-400 line-through" : "font-medium text-[#14321f]"}`}>{item.name}</span>
            </button>
          </SwipeRow>
        </li>
      ))}
    </ul>
  );
}

/** Switch households, or start a new one (euclid.spaces). */
function Households({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<Awaited<ReturnType<typeof euclid.spaces.list>> | null>(null);
  const [name, setName] = useState("");
  useEffect(() => {
    if (open) euclid.spaces.list().then(setList, () => setList([]));
  }, [open]);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const space = await euclid.spaces.create(name.trim());
    await euclid.spaces.open(space.id);
  };
  return (
    <Sheet open={open} onClose={onClose} label="Households">
      <div className="px-5 pt-2 pb-8">
        <h2 className="text-[20px] font-bold">Households</h2>
        <p className="mt-1 text-[14px] text-slate-500">Each has its own list and its own people.</p>
        <ul className="mt-4 overflow-hidden rounded-2xl bg-slate-50">
          {list?.map((s) => (
            <li key={s.id} className="border-t border-slate-200/70 first:border-0">
              <button onClick={() => (s.current ? onClose() : euclid.spaces.open(s.id))} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                <Home size={18} className="text-[#15803d]" />
                <span className="flex-1">
                  <span className="block font-semibold">{s.name}</span>
                  <span className="block text-[13px] text-slate-500">{s.people === 1 ? "Just you" : `${s.people} people`}</span>
                </span>
                {s.current && <Check size={18} strokeWidth={2.6} className="text-[#15803d]" />}
              </button>
            </li>
          ))}
        </ul>
        <form onSubmit={create} className="mt-4 flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New household, like Our flat"
            className="h-11 min-w-0 flex-1 rounded-xl bg-slate-100 px-3.5 text-[15px] outline-none focus:ring-2 focus:ring-[#15803d]/40"
          />
          <button disabled={!name.trim()} className="h-11 rounded-xl bg-brand px-4 font-semibold text-white disabled:opacity-40">
            Start
          </button>
        </form>
      </div>
    </Sheet>
  );
}
