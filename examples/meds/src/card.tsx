import { CardLayout, type CardProps, type Doc } from "@lineform/card";
import { format, parseISO, startOfWeek, addDays } from "date-fns";

// The library card: a capsule that fills in once today's dose is taken, and this week's doses under it.
type Data = { today: Doc<{ takenAt: string }> | null; recent: Doc[] | null; settings: Doc<{ name?: string; time?: string }> | null };

function Capsule({ taken, size }: { taken: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="-rotate-45">
      <defs>
        <linearGradient id="shine" x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="32" y="6" width="36" height="88" rx="18" fill={taken ? "var(--color-taken)" : "var(--color-card)"} stroke={taken ? "none" : "var(--color-line)"} strokeWidth="3" />
      <path d="M32 50 h36 v26 a18 18 0 0 1 -36 0 z" fill={taken ? "#16805a" : "var(--color-accent)"} />
      <rect x="36" y="10" width="12" height="80" rx="6" fill="url(#shine)" />
    </svg>
  );
}

export default function Card({ data, now, size }: CardProps<Data>) {
  const taken = new Set((data.recent ?? []).map((d) => d.id));
  const week = Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(now, { weekStartsOn: 1 }), i));
  const day = (d: Date) => format(d, "yyyy-MM-dd");
  const due = data.settings?.time ? format(parseISO(`2000-01-01T${data.settings.time}`), "h:mm") : null;
  const wide = size === "wide";
  const days = (
    <div className={`flex w-full ${wide ? "gap-1.5" : "justify-between"}`}>
      {week.map((d) => {
        const isToday = day(d) === day(now);
        return (
          <span
            key={day(d)}
            className={`h-[7px] rounded-full ${wide ? "flex-1" : "w-[13px]"} ${taken.has(day(d)) ? "bg-taken" : d > now ? "bg-line/60" : "bg-line"} ${isToday && !taken.has(day(d)) ? "ring-1 ring-accent" : ""}`}
          />
        );
      })}
    </div>
  );
  return (
    <CardLayout className={`${data.today ? "bg-taken/10" : "bg-base"} text-ink`} padding={wide ? 20 : 16} footer={days}>
      <div className={`flex flex-1 ${wide ? "flex-row items-center gap-4" : "flex-col"}`}>
        <div className={wide ? "shrink-0" : "flex flex-1 items-center justify-center"}>
          <Capsule taken={!!data.today} size={wide ? 120 : 84} />
        </div>
        <div className={`flex min-w-0 flex-col ${wide ? "flex-1" : ""}`}>
          <p className={`font-count font-bold leading-none ${wide ? "text-4xl" : "text-2xl"} ${data.today ? "text-taken" : ""}`}>
            {data.today ? "Taken" : due ? `Due ${due}` : "Not yet"}
          </p>
          <p className="mt-1 truncate text-[13px] text-muted">
            {data.today ? `at ${format(parseISO(data.today.takenAt), "h:mm a")}` : (data.settings?.name ?? "Today's dose")}
          </p>
        </div>
      </div>
    </CardLayout>
  );
}
