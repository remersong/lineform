import { format, subDays } from "date-fns";

export const todayKey = () => format(new Date(), "yyyy-MM-dd");

export function lastNDays(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const day = subDays(new Date(), n - 1 - i);
    return { key: format(day, "yyyy-MM-dd"), label: format(day, "EEEEE") };
  });
}
