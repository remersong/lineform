import { euclid } from "@euclid/sdk";
import { useEuclid, useQuery } from "@euclid/sdk/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Demo } from "./demos";
import { NEVER, TESTS, type Test } from "./tests";

// Feel Test: hands-on experiments showing where a Euclid app (a web app in the iPhone hub) feels native and where
// it doesn't. Each rating is saved as ratings/<test id>, so results can be read back afterwards.

type Verdict = "native" | "okay" | "webby";
type Rating = { verdict: Verdict; note?: string; surface?: string };

const VERDICTS: { value: Verdict; label: string; tone: string }[] = [
  { value: "native", label: "Feels native", tone: "bg-emerald-600 text-white" },
  { value: "okay", label: "OK", tone: "bg-slate-500 text-white" },
  { value: "webby", label: "Feels webby", tone: "bg-amber-500 text-white" },
];

const KIND_LABEL: Record<Test["kind"], string> = {
  "web-strength": "Expected: as good as native",
  bridge: "Expected: works, thanks to the hub's native help",
  gap: "Expected: a known weakness of web apps",
  mixed: "Expected: depends on how much effort the app puts in",
};

export function App() {
  const { ready, error } = useEuclid();
  const { data: ratings } = useQuery<Rating>("ratings", { limit: 100 });
  const [open, setOpen] = useState<string | null>(null);
  const [back, setBack] = useState(false);

  // The hub's title follows the screen.
  useEffect(() => {
    if (ready) euclid.shell.setTitle(open ? TESTS.find((t) => t.id === open)!.title : "Feel Test");
  }, [ready, open]);

  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return <p className="p-6 text-slate-500">Loading…</p>;

  const byId = Object.fromEntries((ratings ?? []).map((r) => [r.id, r]));
  const test = TESTS.find((t) => t.id === open);
  if (test) {
    return (
      <Detail
        key={test.id}
        test={test}
        rating={byId[test.id]}
        onBack={() => {
          setBack(true);
          setOpen(null);
        }}
      />
    );
  }

  const rated = TESTS.filter((t) => byId[t.id]).length;
  return (
    <main className={`mx-auto max-w-md space-y-6 p-4 pb-16 ${back ? "pop-in" : ""}`}>
      <header className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight">Feel Test</h1>
        <p className="text-slate-500">
          Try each one and say how it feels. This app is a web app running inside Euclid; the point is to find out where that shows.
        </p>
        <p className="text-sm font-medium text-brand">
          {rated} of {TESTS.length} rated
        </p>
      </header>

      <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {TESTS.map((t) => {
          const v = byId[t.id]?.verdict;
          return (
            <li key={t.id}>
              <button className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-slate-100 dark:active:bg-slate-900" onClick={() => setOpen(t.id)}>
                <span className="flex-1">{t.title}</span>
                {v && <span className={`rounded-full px-2 py-0.5 text-xs ${VERDICTS.find((x) => x.value === v)!.tone}`}>{VERDICTS.find((x) => x.value === v)!.label}</span>}
                <ChevronRight className="size-4 text-slate-400" />
              </button>
            </li>
          );
        })}
      </ul>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-500">What this kind of app can't do</h2>
        <ul className="space-y-2">
          {NEVER.map(([what, why]) => (
            <li key={what} className="rounded-2xl bg-slate-100 p-3 text-sm dark:bg-slate-900">
              <p className="font-medium">{what}</p>
              <p className="text-slate-500">{why}</p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function Detail({ test, rating, onBack }: { test: Test; rating?: Rating & { id: string }; onBack: () => void }) {
  const [note, setNote] = useState(rating?.note ?? "");
  const [saving, setSaving] = useState<Verdict | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function rate(verdict: Verdict) {
    setSaving(verdict);
    setProblem(null);
    try {
      await euclid.data.set("ratings", test.id, { verdict, surface: euclid.surface, ...(note.trim() && { note: note.trim() }) });
    } catch (e) {
      setProblem(`Couldn't save: ${(e as Error).message}`);
    } finally {
      setSaving(null);
    }
  }

  return (
    <main className="push-in mx-auto max-w-md space-y-5 p-4 pb-16">
      <button onClick={onBack} className="-ml-2 flex items-center rounded-lg px-1 py-1 text-brand active:opacity-60">
        <ChevronLeft className="size-5" /> All tests
      </button>
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">{test.title}</h1>
        <p className="text-slate-600 dark:text-slate-300">{test.try}</p>
      </header>

      <Demo id={test.id} />

      <section className="space-y-3 rounded-2xl bg-slate-100 p-4 dark:bg-slate-900">
        <h2 className="font-medium">How does it feel?</h2>
        <div className="grid grid-cols-3 gap-2">
          {VERDICTS.map((v) => (
            <button
              key={v.value}
              onClick={() => rate(v.value)}
              disabled={!!saving}
              className={`rounded-xl px-2 py-3 text-sm font-medium ${rating?.verdict === v.value ? v.tone : "bg-white dark:bg-slate-800"}`}
            >
              {saving === v.value ? "…" : v.label}
            </button>
          ))}
        </div>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional note (saved when you rate)"
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base dark:border-slate-700 dark:bg-slate-800"
        />
        {problem && <p className="text-sm text-red-600">{problem}</p>}
        {rating && (
          <div className="space-y-1 border-t border-slate-200 pt-3 text-sm dark:border-slate-700">
            <p className="font-medium">{KIND_LABEL[test.kind]}</p>
            <p className="text-slate-500">{test.why}</p>
          </div>
        )}
      </section>
    </main>
  );
}
