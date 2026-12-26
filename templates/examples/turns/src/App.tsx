import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Screen, Scroll, SwipeRow } from "@lineform/ui";
import { UserPlus } from "lucide-react";
import { useState } from "react";
import { addChore, removeChore, useChores, useHousehold } from "./data";

export function App() {
  const { ready, error } = useLineform();
  const { data: chores } = useChores();
  const { people, passOn } = useHousehold();
  const [name, setName] = useState("");

  if (error) return <p className="p-6">{error.message}</p>;
  if (!ready) return null;

  return (
    <Screen className="mx-auto max-w-md gap-4 bg-sky-50 p-4 text-sky-950">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight">{lineform.group?.name ?? "Turns"}</h1>
        <button onClick={() => lineform.people.invite({ title: "Who lives here?" })} className="mt-1 flex items-center gap-1.5 py-1 font-semibold text-blue-700 active:opacity-60">
          <UserPlus className="size-4" /> {people.length < 2 ? "Add the people you live with" : `${people.length} people`}
        </button>
      </header>
      <Scroll>
        {chores?.length === 0 && <p className="pt-12 text-center text-sky-950/60">No chores yet. Add the one you argue about most.</p>}
        <ul className="space-y-2">
          {chores?.map((chore) => {
            const who = people.find((p) => p.id === chore.turn);
            return (
              <li key={chore.id} className="overflow-hidden rounded-2xl">
                <SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: () => removeChore(chore) }]}>
                  <div className="flex items-center gap-3 bg-white p-4">
                    <div className="flex-1">
                      <p className="text-lg font-bold">{chore.name}</p>
                      <p className="text-sky-950/60">{who?.isYou ? "Your turn" : who ? `${who.name}'s turn` : "Nobody's turn"}</p>
                    </div>
                    <button
                      onClick={() => {
                        lineform.haptics.notification("success");
                        void passOn(chore);
                      }}
                      className="rounded-xl bg-blue-600 px-4 py-2.5 font-semibold text-white active:opacity-80"
                    >
                      Done
                    </button>
                  </div>
                </SwipeRow>
              </li>
            );
          })}
        </ul>
      </Scroll>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          void addChore(name.trim());
          setName("");
        }}
        className="flex gap-2"
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a chore" className="min-w-0 flex-1 rounded-xl bg-white px-4 py-3 outline-none" />
        <button className="rounded-xl bg-sky-950 px-4 font-semibold text-white active:opacity-80">Add</button>
      </form>
    </Screen>
  );
}
