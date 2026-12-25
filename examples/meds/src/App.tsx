import { euclid } from "@euclid/sdk";
import { useEuclid, useQuery } from "@euclid/sdk/react";
import { Sheet } from "@euclid/ui";
import { format, parseISO, subDays } from "date-fns";
import { Bell, Check } from "lucide-react";
import { useEffect, useState } from "react";

// Meds: did I take it today? One dose document per local day (doses/<yyyy-MM-dd>), so the reminder's lock-screen
// "Taken" button and this app write the same thing. Reminders nag until today's document exists.

type Dose = { takenAt: string; via?: string };
type Settings = { name: string; dose?: string; time: string; nagMinutes: number | null };

const RULE = "daily-dose";
const DEFAULTS: Settings = { name: "Venlafaxine", dose: "75 mg", time: "09:00", nagMinutes: 30 };
const day = (d = new Date()) => format(d, "yyyy-MM-dd");

/** Schedules (or updates) the nagging reminder on iPhone; does nothing on the web. */
async function scheduleReminder(s: Settings) {
  if (!euclid.reminders.supported) return;
  await euclid.reminders.set({
    id: RULE,
    title: `Take ${s.name}`,
    body: s.dose ? `${s.dose}. Tap Taken when you have.` : "Tap Taken when you have.",
    firstAt: s.time,
    ...(s.nagMinutes ? { repeatEveryMinutes: s.nagMinutes, maxPerDay: 12 } : {}),
    doneWhen: { collection: "doses", id: "{date}" },
    action: { label: "Taken", set: { collection: "doses", id: "{date}", data: { takenAt: "{now}", via: "notification" } } },
  });
}

export function App() {
  const { ready, error } = useEuclid();
  const { data: doses, loading } = useQuery<Dose>("doses", { orderBy: "-id", limit: 100 });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [editing, setEditing] = useState(false);
  const [justTook, setJustTook] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    euclid.shell.setTitle("Meds");
    euclid.data.get<Settings>("settings", "me").then(
      (s) => setSettings({ ...DEFAULTS, ...s }),
      () => setSettings(null), // first run
    );
  }, [ready]);

  if (error) return <p className="p-6 text-red-600">{error.message}</p>;
  if (!ready || loading) return <div className="grid h-dvh place-items-center text-muted">Loading…</div>;
  if (settings === null && !editing) return <Welcome onStart={() => setEditing(true)} />;

  const s = settings ?? DEFAULTS;
  const byDay = new Map((doses ?? []).map((d) => [d.id, d]));
  const today = byDay.get(day());
  const streak = countStreak(byDay);

  async function take() {
    setProblem(null);
    try {
      await euclid.data.set<Dose>("doses", day(), { takenAt: new Date().toISOString(), via: "app" });
      euclid.haptics.notification("success");
      setJustTook(true);
      setTimeout(() => setJustTook(false), 800);
      await euclid.reminders.markDone(RULE); // stop today's nagging
    } catch (e) {
      setProblem(`Couldn't save: ${(e as Error).message}`);
    }
  }

  async function undo() {
    const choice = await euclid.ui.dialog({
      kind: "sheet",
      title: "Undo today's dose?",
      message: "Reminders won't start again today.",
      buttons: [
        { id: "undo", label: "Undo", style: "destructive" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice === "undo") await euclid.data.remove("doses", day());
  }

  async function save(next: Settings) {
    setEditing(false);
    setSettings(next);
    try {
      await euclid.data.set("settings", "me", next);
      await scheduleReminder(next);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-6" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 64px)" }}>
      <header className="flex items-start justify-between">
        <div>
          <p className="text-[15px] text-muted">{format(new Date(), "EEEE, MMMM d")}</p>
          <h1 className="font-count text-[32px] leading-tight font-bold tracking-tight">{s.name}</h1>
          {s.dose && <p className="text-[15px] text-muted">{s.dose}</p>}
        </div>
        <button onClick={() => setEditing(true)} aria-label="Reminder settings" className="mt-1 grid size-11 place-items-center rounded-full bg-card text-muted active:scale-95">
          <Bell className="size-5" />
        </button>
      </header>

      <section className="flex flex-1 flex-col items-center justify-center py-10">
        <button
          onClick={today ? undo : take}
          aria-label={today ? `Taken at ${format(parseISO(today.takenAt), "h:mm a")}. Tap to undo.` : "Mark today's dose as taken"}
          className={`relative grid size-56 place-items-center rounded-full transition-[background-color,transform] duration-300 active:scale-95 ${
            today ? "bg-taken text-white shadow-[0_20px_60px_-20px_var(--color-taken)]" : "bg-card text-ink shadow-[0_20px_60px_-25px_rgba(20,33,58,0.35)] ring-1 ring-line"
          }`}
        >
          {justTook && <span className="ring absolute inset-0 rounded-full border-4 border-taken" aria-hidden />}
          {today ? (
            <span className="flex flex-col items-center gap-1">
              <Check className="size-14" strokeWidth={2.5} />
              <span className="font-count text-xl font-semibold">Taken</span>
              <span className="text-sm opacity-85">{format(parseISO(today.takenAt), "h:mm a")}</span>
            </span>
          ) : (
            <span className="flex flex-col items-center gap-1">
              <span className="font-count text-3xl font-bold">Taken</span>
              <span className="text-sm text-muted">tap when you have</span>
            </span>
          )}
        </button>
        {problem && <p className="mt-4 text-center text-sm text-red-600">{problem}</p>}
        <p className="mt-6 text-center text-[15px] text-muted">
          {today
            ? today.via === "notification"
              ? "Logged from the reminder."
              : "Nice. Reminders are off for today."
            : euclid.reminders.supported
              ? `Reminders ${s.nagMinutes ? `every ${s.nagMinutes} minutes` : ""} from ${formatTime(s.time)} until you do.`
              : "Open Meds in Euclid on your iPhone for reminders."}
        </p>
      </section>

      <History byDay={byDay} streak={streak} />

      <Sheet open={editing} onClose={() => setEditing(false)} label="Reminder settings">
        <SettingsForm initial={s} onSave={save} />
      </Sheet>
    </main>
  );
}

function History({ byDay, streak }: { byDay: Map<string, Dose & { id: string }>; streak: number }) {
  const days = Array.from({ length: 35 }, (_, i) => subDays(new Date(), 34 - i));
  return (
    <section className="rounded-3xl bg-card p-5 ring-1 ring-line">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="font-medium">Last 5 weeks</h2>
        <p className="text-[15px] text-muted">
          <span className="font-count text-lg font-semibold text-ink">{streak}</span> day streak
        </p>
      </div>
      <div className="grid grid-cols-7 gap-2" role="img" aria-label={`Taken ${days.filter((d) => byDay.has(day(d))).length} of the last 35 days`}>
        {days.map((d) => {
          const taken = byDay.has(day(d));
          const isToday = day(d) === day();
          return (
            <div
              key={day(d)}
              title={format(d, "MMM d")}
              className={`aspect-square rounded-full ${taken ? "bg-taken" : "bg-line"} ${isToday ? "ring-2 ring-accent ring-offset-2 ring-offset-card" : ""}`}
            />
          );
        })}
      </div>
    </section>
  );
}

function SettingsForm({ initial, onSave }: { initial: Settings; onSave: (s: Settings) => void }) {
  const [s, setS] = useState(initial);
  const field = "w-full rounded-2xl bg-base px-4 py-3 text-[17px] outline-none focus:ring-2 focus:ring-accent";
  return (
    <form
      className="space-y-5 px-5 pb-16"
      onSubmit={(e) => {
        e.preventDefault();
        if (s.name.trim()) onSave({ ...s, name: s.name.trim(), dose: s.dose?.trim() || undefined });
      }}
    >
      <h2 className="font-count text-2xl font-semibold">Reminder</h2>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-medium">Medication</span>
        <input className={field} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} maxLength={40} />
      </label>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-medium">Dose</span>
        <input className={field} value={s.dose ?? ""} placeholder="75 mg" onChange={(e) => setS({ ...s, dose: e.target.value })} maxLength={30} />
      </label>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-medium">Remind me at</span>
        <input className={field} type="time" value={s.time} onChange={(e) => e.target.value && setS({ ...s, time: e.target.value })} />
      </label>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-[15px] font-medium">Then remind me again</legend>
        <div className="grid grid-cols-4 gap-2">
          {[
            [null, "Once"],
            [15, "15 min"],
            [30, "30 min"],
            [60, "Hourly"],
          ].map(([v, label]) => (
            <button
              type="button"
              key={String(label)}
              onClick={() => {
                euclid.haptics.selection();
                setS({ ...s, nagMinutes: v as number | null });
              }}
              className={`rounded-xl py-2.5 text-[15px] font-medium ${s.nagMinutes === v ? "bg-ink text-card" : "bg-base active:bg-line"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">Until you tap Taken, here or on the notification.</p>
      </fieldset>
      <button className="w-full rounded-2xl bg-accent py-4 text-[17px] font-semibold text-white active:opacity-90">Save</button>
    </form>
  );
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <div className="grid size-20 place-items-center rounded-3xl bg-card text-4xl ring-1 ring-line">💊</div>
      <div className="space-y-2">
        <h1 className="font-count text-3xl font-bold">Never wonder "did I take it?"</h1>
        <p className="text-[17px] leading-relaxed text-muted">
          One tap a day. On iPhone, Meds reminds you until you do, and you can tap Taken right on the notification.
        </p>
      </div>
      <button onClick={onStart} className="rounded-2xl bg-accent py-4 text-[17px] font-semibold text-white active:opacity-90">
        Set it up
      </button>
    </main>
  );
}

function countStreak(byDay: Map<string, unknown>) {
  // Today counts if taken; otherwise the streak runs through yesterday.
  let n = 0;
  for (let d = byDay.has(day()) ? new Date() : subDays(new Date(), 1); byDay.has(day(d)); d = subDays(d, 1)) n++;
  return n;
}

function formatTime(hhmm: string) {
  return format(parseISO(`2000-01-01T${hhmm}`), "h:mm a");
}
