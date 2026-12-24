import { useState } from "react";
import { Header } from "./components/Header";
import { DoseButton } from "./components/DoseButton";
import { History } from "./components/History";
import { WeekChart } from "./components/WeekChart";
import { loadDoses, saveDose, removeDose, type Dose } from "./lib/storage";
import { todayKey } from "./lib/dates";

export function App() {
  const [doses, setDoses] = useState<Dose[]>(() => loadDoses());
  const today = todayKey();
  const takenToday = doses.some((d) => d.date === today);

  return (
    <main className="mx-auto max-w-md space-y-6 p-4 text-slate-900">
      <Header medication="Venlafaxine" dose="75 mg" />
      <DoseButton
        taken={takenToday}
        onTake={() => setDoses(saveDose(today))}
        onUndo={() => setDoses(removeDose(today))}
      />
      <WeekChart doses={doses} />
      <History doses={doses} />
    </main>
  );
}
