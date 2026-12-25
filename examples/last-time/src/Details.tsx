import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { useState } from "react";
import { age, dueLine, every, status, today, typicalGap, type Thing } from "./model";

const row = "flex w-full items-center justify-between rounded-2xl bg-base px-4 py-3.5 text-[17px] font-medium";

/** Everything about one thing: when you did it, how often you really do, and changing it. */
export function Details({
  thing,
  onLog,
  onRemoveDate,
  onEdit,
  onDelete,
}: {
  thing: Thing & { id: string };
  onLog: (date: string) => void;
  onRemoveDate: (date: string) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const s = status(thing);
  const history = thing.history ?? [];
  const gap = typicalGap(history);
  const { count, unit } = age(s.elapsed);
  const [otherDay, setOtherDay] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className="space-y-6">
      <header className="flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[18px] bg-base text-3xl">{thing.emoji ?? "•"}</span>
        <div className="min-w-0">
          <h2 className="font-count truncate text-2xl font-semibold">{thing.name}</h2>
          <p className="text-[15px] text-muted">{[every(thing.everyDays) ?? "No schedule", gap && `usually ${gap} days apart`].filter(Boolean).join(", ")}</p>
        </div>
      </header>

      <div className="flex items-baseline gap-2">
        <span className={`font-count text-6xl font-semibold tracking-tight tabular-nums ${s.state === "late" ? "text-late" : ""}`}>{count}</span>
        <span className="font-count text-xl text-muted">{unit && `${unit} ago`}</span>
        <span className={`ml-auto text-[15px] ${s.state === "late" ? "font-medium text-late" : "text-muted"}`}>{dueLine(thing, s)}</span>
      </div>

      <div className="space-y-2">
        <button className={`${row} bg-fresh/20`} onClick={() => onLog(today())} disabled={history[0] === today()}>
          {history[0] === today() ? "Done today" : "Did it today"}
        </button>
        {!otherDay ? (
          <button className={row} onClick={() => setOtherDay(true)}>
            Did it on another day
          </button>
        ) : (
          <input
            type="date"
            autoFocus
            max={today()}
            className={row}
            onChange={(e) => {
              if (e.target.value) {
                onLog(e.target.value);
                setOtherDay(false);
              }
            }}
          />
        )}
      </div>

      {history.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[15px] font-medium">History</h3>
          <ol className="divide-y divide-line">
            {history.map((d, i) => {
              const next = history[i + 1];
              const between = next ? differenceInCalendarDays(parseISO(d), parseISO(next)) : null;
              return (
                <li key={d} className="flex items-center gap-3 py-2.5">
                  <span className="flex-1 text-[16px]">{format(parseISO(d), "EEE, MMM d, yyyy")}</span>
                  {between !== null && <span className="text-[14px] text-muted tabular-nums">{between} days after</span>}
                  <button onClick={() => onRemoveDate(d)} aria-label={`Remove ${d}`} className="grid size-8 place-items-center rounded-full text-muted active:bg-base">
                    ×
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <div className="flex gap-2">
        <button className={`${row} flex-1 justify-center`} onClick={onEdit}>
          Edit
        </button>
        <button className={`${row} flex-1 justify-center text-late`} onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}>
          {confirmDelete ? "Tap again to delete" : "Delete"}
        </button>
      </div>
    </div>
  );
}
