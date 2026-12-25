import { euclid } from "@euclid/sdk";
import { useEuclid, useQuery } from "@euclid/sdk/react";
import { Screen, Scroll } from "@euclid/ui";
import { useState } from "react";

type Item = { text: string };

export function App() {
  const { ready, error } = useEuclid();
  const { data: items } = useQuery<Item>("items", { orderBy: "-createdAt" });
  const [text, setText] = useState("");

  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return <p className="p-6 text-slate-500">Loading…</p>;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    await euclid.data.insert("items", { text: text.trim() });
    setText("");
  }

  return (
    // The screen fits the phone; only the list scrolls.
    <Screen className="mx-auto max-w-md gap-4 p-4 text-slate-900">
      <h1 className="text-2xl font-semibold">My App</h1>
      <form onSubmit={add} className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add something"
          className="flex-1 rounded-xl border border-slate-300 px-3 py-2"
        />
        <button className="rounded-xl bg-brand px-4 py-2 font-medium text-white">Add</button>
      </form>
      <Scroll>
      <ul className="divide-y divide-slate-100">
        {items?.map((item) => (
          <li key={item.id} className="flex items-center justify-between py-2">
            <span>{item.text}</span>
            <button onClick={() => euclid.data.remove("items", item.id)} className="text-sm text-slate-400">
              Remove
            </button>
          </li>
        ))}
      </ul>
      </Scroll>
    </Screen>
  );
}
