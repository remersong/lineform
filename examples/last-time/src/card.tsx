import type { CardProps, Doc } from "@euclid/card";
import { age, status, type Thing } from "./model";

// The library card: the most overdue things as the app's own tiles, glasses that drain until they're due.
const FILL = { fresh: "bg-fresh/30", due: "bg-due/40", late: "bg-late/0", never: "bg-transparent", untimed: "bg-transparent" };

function Glass({ thing, big }: { thing: Thing; big: boolean }) {
  const s = status(thing);
  const { count, unit } = age(s.elapsed);
  const late = s.state === "late";
  return (
    <div className={`relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[18px] p-3 ${late ? "bg-late/12 ring-1 ring-late/40" : "bg-raised ring-1 ring-line"}`}>
      <div className={`absolute inset-x-0 bottom-0 ${FILL[s.state]}`} style={{ height: `${Math.round(s.level * 100)}%` }} />
      <div className="relative flex flex-1 flex-col">
        <span className={big ? "text-4xl" : "text-2xl"}>{thing.emoji ?? "•"}</span>
        <span className="flex-1" />
        <span className={`font-count font-bold leading-none ${big ? "text-5xl" : "text-3xl"} ${late ? "text-late" : "text-ink"}`}>{count}</span>
        <span className={`text-[12px] font-semibold ${late ? "text-late" : "text-muted"}`}>{unit || "today"}</span>
        <span className={`mt-1 truncate text-[12px] text-ink ${big ? "pr-[calc(var(--euclid-card-notch)-22px)]" : ""}`}>{thing.name}</span>
      </div>
    </div>
  );
}

export default function Card({ data, now, size }: CardProps<{ things: Doc<Thing>[] | null }>) {
  const things = (data.things ?? []).slice().sort((a, b) => status(b, now).urgency - status(a, now).urgency);
  if (things.length === 0) {
    return (
      <div className="flex h-full flex-col justify-end bg-base p-4 text-ink">
        <span className="text-4xl">⏳</span>
        <p className="mt-2 font-count text-xl font-bold">When did you last…?</p>
        <p className="pr-[var(--euclid-card-notch)] text-[13px] text-muted">Add the things you do now and then.</p>
      </div>
    );
  }
  return (
    <div className={`flex h-full gap-2 bg-base p-2.5 ${size === "wide" ? "pr-[var(--euclid-card-notch)]" : ""}`}>
      {things.slice(0, size === "wide" ? 3 : 1).map((t) => (
        <Glass key={t.id} thing={t} big={size === "small"} />
      ))}
    </div>
  );
}
