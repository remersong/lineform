import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { format } from "date-fns";
import { PullToRefresh, Sheet } from "@lineform/ui";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Details } from "./Details";
import { MAX_HISTORY, status, today, type Thing } from "./model";
import { ThingForm } from "./ThingForm";
import { Tile } from "./Tile";

type Doc = Thing & { id: string };
type Panel = { kind: "add" } | { kind: "details"; id: string } | { kind: "edit"; id: string } | null;

const withDate = (history: string[] = [], date: string) => [...new Set([date, ...history])].sort().reverse().slice(0, MAX_HISTORY);

export function App() {
  const { ready, error } = useLineform();
  const [things, setThings] = useState<Doc[] | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [justDone, setJustDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Shared with everyone in the app (a household), so reload whenever the app comes back to the front.
  const load = useCallback(async () => {
    try {
      const page = await lineform.data.query<Thing>("things", { limit: 100 });
      setThings(page.items);
      setProblem(null);
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (!ready) return;
    lineform.shell.setTitle("Last Time");
    load();
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [ready, load]);

  function show(text: string, undo?: () => void) {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }

  /** Changes a thing on screen right away, then saves; puts it back if saving fails. */
  async function change(id: string, patch: Partial<Thing>) {
    const before = things?.find((t) => t.id === id);
    if (!before) return;
    setThings((list) => list!.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    try {
      await lineform.data.update("things", id, patch);
    } catch (e) {
      setThings((list) => list!.map((t) => (t.id === id ? before : t)));
      show(`Couldn't save: ${(e as Error).message}`);
    }
  }

  function markDone(t: Doc, date = today()) {
    const previous = t.history ?? [];
    if (previous[0] === date && date === today()) return show(`${t.name} is already done today`);
    change(t.id, { history: withDate(previous, date) });
    lineform.haptics.impact("medium");
    setJustDone(t.id);
    setTimeout(() => setJustDone((id) => (id === t.id ? null : id)), 1000);
    show(date === today() ? `${t.name}: done today` : `${t.name}: added ${format(new Date(`${date}T12:00`), "MMM d")}`, () =>
      change(t.id, { history: previous }),
    );
  }

  async function add(t: Thing) {
    setPanel(null);
    try {
      const doc = await lineform.data.insert<Thing>("things", t);
      setThings((list) => [...(list ?? []), doc]);
    } catch (e) {
      show(`Couldn't add it: ${(e as Error).message}`);
    }
  }

  async function remove(t: Doc) {
    const choice = await lineform.ui.dialog({
      kind: "sheet",
      title: `Delete ${t.name}?`,
      message: "Its history goes too.",
      buttons: [
        { id: "delete", label: "Delete", style: "destructive" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice !== "delete") return;
    lineform.haptics.notification("success");
    setPanel(null);
    setThings((list) => list!.filter((x) => x.id !== t.id));
    try {
      await lineform.data.remove("things", t.id);
      show(`Deleted ${t.name}`);
    } catch (e) {
      setThings((list) => [...list!, t]);
      show(`Couldn't delete: ${(e as Error).message}`);
    }
  }

  if (error) return <p className="p-6 text-late">{error.message}</p>;

  const sorted = [...(things ?? [])].sort((a, b) => status(b).urgency - status(a).urgency || a.name.localeCompare(b.name));
  const late = sorted.filter((t) => status(t).state === "late").length;
  const due = sorted.filter((t) => status(t).state === "due").length;
  const summary =
    !things || things.length === 0
      ? null
      : late
        ? `${late} overdue${due ? `, ${due} due soon` : ""}`
        : due
          ? `${due} due soon`
          : "Everything's fresh";
  const open = panel && panel.kind !== "add" ? things?.find((t) => t.id === panel.id) : undefined;

  return (
    <main className="mx-auto max-w-xl px-4 pt-6" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 72px)" }}>
      <header className="mb-6 flex items-end justify-between gap-4 px-1">
        <div>
          <p className="text-[15px] text-muted">{format(new Date(), "EEEE, MMMM d")}</p>
          <h1 className="font-count text-[34px] leading-tight font-bold tracking-tight">Last time</h1>
          {summary && <p className={`mt-0.5 text-[15px] font-medium ${late ? "text-late" : "text-muted"}`}>{summary}</p>}
        </div>
        {!!things?.length && (
          <button onClick={() => setPanel({ kind: "add" })} aria-label="Track something" className="mb-1 grid size-11 place-items-center rounded-full bg-ink text-base active:scale-95">
            <Plus className="size-6" strokeWidth={2.5} />
          </button>
        )}
      </header>

      {problem && <p className="mb-4 rounded-2xl bg-late/10 p-4 text-[15px] text-late">{problem}</p>}

      {!ready || !things ? (
        <div className="grid grid-cols-2 gap-3" aria-label="Loading">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-[22px] bg-raised" />
          ))}
        </div>
      ) : things.length === 0 ? (
        <Empty onAdd={() => setPanel({ kind: "add" })} />
      ) : (
        <PullToRefresh onRefresh={load}>
          <div className="grid grid-cols-2 gap-3">
            {sorted.map((t) => (
              <Tile key={t.id} thing={t} justDone={justDone === t.id} onDone={() => markDone(t)} onOpen={() => setPanel({ kind: "details", id: t.id })} />
            ))}
          </div>
          <p className="mt-5 text-center text-[13px] text-muted">Tap when you do something. Press and hold for history.</p>
        </PullToRefresh>
      )}

      {panel?.kind === "add" && (
        <Sheet open label="Track something" onClose={() => setPanel(null)}>
          <div className="px-5 pb-14">
            <ThingForm onSave={add} onCancel={() => setPanel(null)} />
          </div>
        </Sheet>
      )}
      {panel?.kind === "details" && open && (
        <Sheet open label={open.name} onClose={() => setPanel(null)}>
          <div className="px-5 pb-14">
            <Details
              thing={open}
              onLog={(date) => markDone(open, date)}
              onRemoveDate={(date) => change(open.id, { history: (open.history ?? []).filter((d) => d !== date) })}
              onEdit={() => setPanel({ kind: "edit", id: open.id })}
              onDelete={() => remove(open)}
            />
          </div>
        </Sheet>
      )}
      {panel?.kind === "edit" && open && (
        <Sheet open label={`Edit ${open.name}`} onClose={() => setPanel({ kind: "details", id: open.id })}>
          <div className="px-5 pb-14">
            <ThingForm
              initial={open}
              onSave={(t) => {
                change(open.id, { name: t.name, emoji: t.emoji, everyDays: t.everyDays ?? null });
                setPanel({ kind: "details", id: open.id });
              }}
              onCancel={() => setPanel({ kind: "details", id: open.id })}
            />
          </div>
        </Sheet>
      )}

      {toast && (
        <div
          role="status"
          className="fixed inset-x-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink py-3 pr-2 pl-4 text-base shadow-lg"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 52px)" }}
        >
          <span className="flex-1 truncate text-[15px]">{toast.text}</span>
          {toast.undo && (
            <button
              className="rounded-xl px-3 py-1.5 text-[15px] font-semibold text-fresh"
              onClick={() => {
                toast.undo!();
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </main>
  );
}

function Empty({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="space-y-5 rounded-[28px] bg-raised p-6 ring-1 ring-line">
      {/* A tiny demo of the idea: one full glass, one half, one empty. */}
      <div className="flex gap-2" aria-hidden>
        {[1, 0.45, 0].map((level, i) => (
          <div key={i} className={`relative h-16 flex-1 overflow-hidden rounded-2xl ${level === 0 ? "bg-late/10 ring-1 ring-late/30" : "bg-base"}`}>
            <div className={`absolute inset-x-0 bottom-0 ${level > 0.5 ? "bg-fresh/25" : "bg-due/35"}`} style={{ height: `${level * 100}%` }}>
              <div className={`h-[3px] ${level > 0.5 ? "bg-fresh" : "bg-due"}`} />
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <h2 className="font-count text-xl font-semibold">When did you last…?</h2>
        <p className="text-[16px] leading-relaxed text-muted">
          Add the things you do every so often, like changing the air filter or getting a haircut. Each one drains as time passes and refills when you
          tap it.
        </p>
      </div>
      <button onClick={onAdd} className="w-full rounded-2xl bg-ink py-4 text-[17px] font-semibold text-base active:scale-[0.99]">
        Track your first thing
      </button>
    </div>
  );
}
