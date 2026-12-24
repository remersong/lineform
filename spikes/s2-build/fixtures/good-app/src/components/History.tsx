import { format, parseISO } from "date-fns";
import type { Dose } from "../lib/storage";

export function History({ doses }: { doses: Dose[] }) {
  if (doses.length === 0) return <p className="text-center text-sm text-slate-400">No doses logged yet.</p>;
  return (
    <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
      {doses.map((d) => (
        <li key={d.date} className="flex justify-between px-4 py-3 text-sm">
          <span>{format(parseISO(d.date), "EEE, MMM d")}</span>
          <span className="text-slate-500">{format(parseISO(d.takenAt), "h:mm a")}</span>
        </li>
      ))}
    </ul>
  );
}
