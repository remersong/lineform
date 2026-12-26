import { lineform } from "@lineform/sdk";
import { useQuery } from "@lineform/sdk/react";
import { format } from "date-fns";
import { Check, Pill } from "lucide-react";

type Dose = { takenAt: string };

export function App() {
  const today = format(new Date(), "yyyy-MM-dd");
  const { data } = useQuery<Dose>("doses", { orderBy: "-createdAt", limit: 7 });
  const taken = data?.some((d) => d.id === today);
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold">
        <Pill className="size-6 text-brand" /> Venlafaxine
      </h1>
      <button
        className="w-full rounded-2xl bg-brand py-6 text-lg font-semibold text-white"
        onClick={() => lineform.data.set("doses", today, { takenAt: new Date().toISOString() })}
      >
        <Check className="inline size-5" /> {taken ? "Taken today" : "Mark taken"}
      </button>
    </main>
  );
}
