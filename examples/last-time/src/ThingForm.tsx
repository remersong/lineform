import { format, subDays } from "date-fns";
import { useState } from "react";
import { EMOJI, SUGGESTIONS, today, type Thing } from "./model";

type Unit = "days" | "weeks" | "months";
const UNIT_DAYS: Record<Unit, number> = { days: 1, weeks: 7, months: 30 };

function splitEvery(days: number | null | undefined): { n: number; unit: Unit | "none" } {
  if (days === null) return { n: 2, unit: "none" };
  if (!days) return { n: 2, unit: "weeks" }; // new things start at every 2 weeks
  if (days % 30 === 0) return { n: days / 30, unit: "months" };
  if (days % 7 === 0) return { n: days / 7, unit: "weeks" };
  return { n: days, unit: "days" };
}

const LAST_OPTIONS = [
  { label: "Today", date: () => today() },
  { label: "Yesterday", date: () => format(subDays(new Date(), 1), "yyyy-MM-dd") },
  { label: "A week ago", date: () => format(subDays(new Date(), 7), "yyyy-MM-dd") },
  { label: "Not yet", date: () => null },
] as const;

const field = "w-full rounded-2xl bg-base px-4 py-3.5 text-[17px] outline-none ring-fresh focus:ring-2";
const chip = (on: boolean) =>
  `rounded-full px-3.5 py-2 text-[15px] font-medium transition-colors ${on ? "bg-ink text-base" : "bg-base text-ink active:bg-line"}`;

/** Adding a thing (with "when did you last do it?") or editing one. */
export function ThingForm({ initial, onSave, onCancel }: { initial?: Thing; onSave: (t: Thing) => void; onCancel: () => void }) {
  const editing = !!initial;
  const [name, setName] = useState(initial?.name ?? "");
  const [emoji, setEmoji] = useState(initial?.emoji ?? "");
  const start = splitEvery(initial?.everyDays);
  const [n, setN] = useState(start.n);
  const [unit, setUnit] = useState<Unit | "none">(start.unit);
  const [last, setLast] = useState<string>("Today");
  const [lastDate, setLastDate] = useState(today());

  function pick(s: (typeof SUGGESTIONS)[number]) {
    setName(s.name);
    setEmoji(s.emoji);
    const e = splitEvery(s.everyDays);
    setN(e.n);
    setUnit(e.unit);
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const everyDays = unit === "none" ? null : Math.max(1, n) * UNIT_DAYS[unit];
    if (editing) return onSave({ ...initial, name: name.trim(), emoji: emoji || undefined, everyDays });
    const option = LAST_OPTIONS.find((o) => o.label === last);
    const date = last === "Pick a day" ? lastDate : option?.date();
    onSave({ name: name.trim(), emoji: emoji || undefined, everyDays, history: date ? [date] : [] });
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <h2 className="font-count text-2xl font-semibold">{editing ? "Edit" : "Track something"}</h2>

      {!editing && !name && (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button type="button" key={s.name} onClick={() => pick(s)} className={chip(false)}>
              {s.emoji} {s.name}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-3">
        <input autoFocus={editing} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="What do you do now and then?" className={field} />
        <div className="-mx-5 flex gap-1 overflow-x-auto px-5 pb-1">
          {EMOJI.map((e) => (
            <button
              type="button"
              key={e}
              onClick={() => setEmoji(emoji === e ? "" : e)}
              aria-label={`Icon ${e}`}
              aria-pressed={emoji === e}
              className={`grid size-11 shrink-0 place-items-center rounded-full text-[22px] ${emoji === e ? "bg-fresh/25 ring-2 ring-fresh" : ""}`}
            >
              {e}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-3 text-[15px] font-medium">How often?</legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(unit === "none")} onClick={() => setUnit("none")}>
            No schedule
          </button>
          {(["days", "weeks", "months"] as const).map((u) => (
            <button type="button" key={u} className={chip(unit === u)} onClick={() => setUnit(u)}>
              {u[0]!.toUpperCase() + u.slice(1)}
            </button>
          ))}
        </div>
        {unit !== "none" && (
          <div className="flex items-center gap-4">
            <span className="text-[17px]">Every</span>
            <div className="flex items-center rounded-full bg-base">
              <button type="button" aria-label="Fewer" onClick={() => setN((v) => Math.max(1, v - 1))} className="size-11 text-2xl text-muted">
                −
              </button>
              <span className="font-count w-10 text-center text-2xl font-semibold tabular-nums">{n}</span>
              <button type="button" aria-label="More" onClick={() => setN((v) => Math.min(365, v + 1))} className="size-11 text-2xl text-muted">
                +
              </button>
            </div>
            <span className="text-[17px]">{n === 1 ? unit.slice(0, -1) : unit}</span>
          </div>
        )}
      </fieldset>

      {!editing && (
        <fieldset className="space-y-3">
          <legend className="mb-3 text-[15px] font-medium">When did you last do it?</legend>
          <div className="flex flex-wrap gap-2">
            {[...LAST_OPTIONS.map((o) => o.label), "Pick a day"].map((label) => (
              <button type="button" key={label} className={chip(last === label)} onClick={() => setLast(label)}>
                {label}
              </button>
            ))}
          </div>
          {last === "Pick a day" && <input type="date" value={lastDate} max={today()} onChange={(e) => setLastDate(e.target.value)} className={field} />}
        </fieldset>
      )}

      <div className="flex gap-3 pt-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-2xl bg-base py-4 text-[17px] font-semibold">
          Cancel
        </button>
        <button disabled={!name.trim()} className="flex-[2] rounded-2xl bg-ink py-4 text-[17px] font-semibold text-base disabled:opacity-30">
          {editing ? "Save" : "Start tracking"}
        </button>
      </div>
    </form>
  );
}
