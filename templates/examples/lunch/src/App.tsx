import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Screen, Scroll, ToastProvider, useToast } from "@lineform/ui";
import { useState } from "react";
import { addPlace, useMyVote, usePlaces, useTotals, vote } from "./data";

export function App() {
  const { ready, error } = useLineform();
  if (error) return <p className="p-6">{error.message}</p>;
  if (!ready) return null;
  return <ToastProvider><Today /></ToastProvider>;
}

function Today() {
  const toast = useToast();
  const { data: places } = usePlaces();
  const totals = useTotals();
  const mine = useMyVote();
  const [name, setName] = useState("");
  const most = Math.max(1, ...Object.values(totals));

  return (
    <Screen className="mx-auto max-w-md gap-4 bg-violet-950 p-4 text-white">
      <h1 className="text-3xl font-extrabold tracking-tight">Where to today?</h1>
      <Scroll>
        {places?.length === 0 && <p className="pt-12 text-center text-white/60">Add the first place to choose from.</p>}
        <div className="space-y-2">
          {places?.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                lineform.haptics.selection();
                vote(p.id).catch((e: Error) => toast(e.message));
              }}
              className={`relative flex w-full justify-between overflow-hidden rounded-2xl bg-white/10 p-4 text-left text-lg font-semibold active:opacity-70 ${p.id === mine ? "ring-2 ring-white" : ""}`}
            >
              <span className="absolute inset-y-0 left-0 bg-violet-600 transition-all" style={{ width: `${((totals[p.id] ?? 0) / most) * 100}%` }} />
              <span className="relative">{p.name}</span>
              <span className="relative">{totals[p.id] ?? 0}</span>
            </button>
          ))}
        </div>
      </Scroll>
      <form onSubmit={(e) => (e.preventDefault(), name.trim() && void addPlace(name.trim()), setName(""))} className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a place" className="min-w-0 flex-1 rounded-xl bg-white/10 px-4 py-3 outline-none" />
        <button className="rounded-xl bg-white px-4 font-semibold text-violet-950 active:opacity-80">Add</button>
      </form>
    </Screen>
  );
}
