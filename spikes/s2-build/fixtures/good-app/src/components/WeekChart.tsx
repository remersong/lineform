import { Bar, BarChart, ResponsiveContainer, XAxis } from "recharts";
import { lastNDays } from "../lib/dates";
import type { Dose } from "../lib/storage";

export function WeekChart({ doses }: { doses: Dose[] }) {
  const taken = new Set(doses.map((d) => d.date));
  const data = lastNDays(7).map(({ key, label }) => ({ label, taken: taken.has(key) ? 1 : 0 }));
  return (
    <div className="h-32 rounded-2xl bg-slate-50 p-2">
      <ResponsiveContainer>
        <BarChart data={data}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
          <Bar dataKey="taken" fill="var(--color-brand)" radius={6} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
