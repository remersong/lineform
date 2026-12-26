import { z } from "zod";

// Stand-in for lineform.data until the SDK exists.
const Dose = z.object({ date: z.string(), takenAt: z.string() });
export type Dose = z.infer<typeof Dose>;

const KEY = "meds.doses";

export function loadDoses(): Dose[] {
  try {
    return z.array(Dose).parse(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function persist(doses: Dose[]) {
  const sorted = [...doses].sort((a, b) => b.date.localeCompare(a.date));
  try {
    localStorage.setItem(KEY, JSON.stringify(sorted));
  } catch {}
  return sorted;
}

export const saveDose = (date: string) =>
  persist([...loadDoses().filter((d) => d.date !== date), { date, takenAt: new Date().toISOString() }]);

export const removeDose = (date: string) => persist(loadDoses().filter((d) => d.date !== date));
