import { lineform } from "@lineform/sdk";
import { PullToRefresh, Segmented, Sheet, Stepper, SwipeRow, Toggle, useToast } from "@lineform/ui";
import { useEffect, useState } from "react";

// One hands-on demo per test (see tests.ts). Navigation, sheets and swipe rows come from @lineform/ui (ADR-026), the
// platform's answer to "web apps have to rebuild what UIKit gives native apps".

const card = "rounded-2xl border border-slate-200 p-4 dark:border-slate-800";
const button = "rounded-xl bg-brand px-4 py-3 font-medium text-white active:opacity-80";
const subtle = "rounded-xl border border-slate-300 px-4 py-3 font-medium active:bg-slate-100 dark:border-slate-700 dark:active:bg-slate-800";

export function Demo({ id }: { id: string }) {
  switch (id) {
    case "nav":
      return <p className="text-sm text-slate-500">You're doing it: this screen slid in with CSS. Swipe from the left edge and see what happens.</p>;
    case "scroll":
      return <LongList />;
    case "swipe":
      return <SwipeList />;
    case "sheet":
      return <SheetDemo />;
    case "keyboard":
      return <KeyboardDemo />;
    case "haptics":
      return <HapticsDemo />;
    case "camera":
      return <CameraDemo />;
    case "location":
      return <LocationDemo />;
    case "motion":
      return <MotionDemo />;
    case "offline":
      return <OfflineDemo />;
    case "update":
      return <UpdateDemo />;
    case "press":
      return <PressDemo />;
    case "dark":
      return <DarkDemo />;
    case "controls":
      return <ControlsDemo />;
    default:
      return null;
  }
}

const WORDS = ["apple", "banana", "cherry", "delta", "echo", "falcon", "garnet", "harbor", "indigo", "juniper", "kestrel", "lemon", "maple", "nectar", "orbit", "pepper", "quartz", "raven", "sierra", "tango", "umber", "violet", "willow", "xenon", "yarrow", "zephyr"];

function LongList() {
  const rows = Array.from({ length: 2000 }, (_, i) => `${WORDS[i % 26]} ${Math.floor(i / 26) + 1}`).sort();
  const groups = new Map<string, string[]>();
  for (const r of rows) groups.set(r[0]!.toUpperCase(), [...(groups.get(r[0]!.toUpperCase()) ?? []), r]);
  return (
    <div className="-mx-4">
      {[...groups].map(([letter, items]) => (
        <section key={letter}>
          <h3 className="sticky top-0 z-10 bg-slate-100/90 px-4 py-1 text-xs font-semibold text-slate-500 backdrop-blur dark:bg-slate-900/90">{letter}</h3>
          {items.map((r) => (
            <div key={r} className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              {r}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function SwipeList() {
  const [items, setItems] = useState(["Milk", "Eggs", "Coffee", "Bread", "Spinach", "Lemons", "Rice"]);
  const [flagged, setFlagged] = useState<string[]>([]);
  return (
    <ul className="-mx-4 border-y border-slate-200 dark:border-slate-800">
      {items.map((item) => (
        <li key={item} className="border-b border-slate-200 last:border-0 dark:border-slate-800">
          <SwipeRow
            actions={[
              { label: "Delete", tone: "destructive", onAction: () => setItems((l) => l.filter((x) => x !== item)) },
              { label: flagged.includes(item) ? "Unflag" : "Flag", tone: "neutral", onAction: () => setFlagged((f) => (f.includes(item) ? f.filter((x) => x !== item) : [...f, item])) },
            ]}
          >
            <div className="flex items-center gap-3 px-4 py-3.5">
              <span className="flex-1">{item}</span>
              {flagged.includes(item) && <span className="text-amber-500">⚑</span>}
            </div>
          </SwipeRow>
        </li>
      ))}
    </ul>
  );
}

function SheetDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={button} onClick={() => setOpen(true)}>
        Open sheet
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} detents={[0.45, 0.9]} label="Example sheet">
        <div className="space-y-3 px-5 pb-6">
          <h3 className="text-lg font-semibold">A sheet from @lineform/ui</h3>
          <p className="text-slate-500">
            Drag it between its two stops, flick it down to close, or tap outside. The speed of your flick carries into the spring, like in Maps.
          </p>
          {Array.from({ length: 12 }, (_, i) => (
            <p key={i} className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
              Row {i + 1}: scroll me when the sheet is tall; drag down from the top to shrink it.
            </p>
          ))}
        </div>
      </Sheet>
    </>
  );
}

function KeyboardDemo() {
  const [saved, setSaved] = useState(false);
  const field = "w-full rounded-xl border border-slate-300 bg-transparent px-3 py-3 text-base dark:border-slate-700";
  return (
    <form className="space-y-3 pb-24" onSubmit={(e) => (e.preventDefault(), setSaved(true))}>
      <label className="block space-y-1">
        <span className="text-sm text-slate-500">Name</span>
        <input className={field} autoComplete="name" placeholder="Robert" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-slate-500">Email</span>
        <input className={field} type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-slate-500">Price (decimal keypad)</span>
        <input className={field} inputMode="decimal" placeholder="0.00" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-slate-500">Date (system picker)</span>
        <input className={field} type="date" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm text-slate-500">Notes</span>
        <textarea className={field} rows={3} />
      </label>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <button className={`${button} w-full`}>{saved ? "Saved ✓" : "Save (a fixed footer)"}</button>
      </div>
    </form>
  );
}

function HapticsDemo() {
  const web = typeof navigator !== "undefined" && "vibrate" in navigator;
  const buttons: [string, () => void][] = [
    ["Light", () => lineform.haptics.impact("light")],
    ["Heavy", () => lineform.haptics.impact("heavy")],
    ["Tick", () => lineform.haptics.selection()],
    ["Success", () => lineform.haptics.notification("success")],
    ["Warning", () => lineform.haptics.notification("warning")],
    ["Error", () => lineform.haptics.notification("error")],
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {buttons.map(([label, run]) => (
          <button key={label} className={subtle} onClick={run}>
            {label}
          </button>
        ))}
      </div>
      <p className="text-sm text-slate-500">
        These go through the hub to the iPhone's haptic engine. The web itself has none here (<code>navigator.vibrate</code> is {web ? "available" : "missing"}).
      </p>
    </div>
  );
}

function CameraDemo() {
  const [url, setUrl] = useState<string | null>(null);
  const [info, setInfo] = useState("");
  async function pick(camera: boolean) {
    const [file] = await lineform.photos.pick({ camera });
    if (!file) return;
    setUrl(URL.createObjectURL(file));
    setInfo(`${file.type}, ${(file.size / 1024).toFixed(0)} KB. Resized on the phone before the app got it.`);
  }
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button className={button} onClick={() => pick(true)}>
          Take photo
        </button>
        <button className={subtle} onClick={() => pick(false)}>
          Choose photo
        </button>
      </div>
      {url && <img src={url} alt="" className="w-full rounded-2xl" />}
      {info && <p className="text-sm text-slate-500">{info}</p>}
    </div>
  );
}

function LocationDemo() {
  const [state, setState] = useState<string | null>(null);
  async function locate() {
    setState("Locating…");
    const started = performance.now();
    try {
      const l = await lineform.location.get();
      setState(`${l.latitude.toFixed(4)}, ${l.longitude.toFixed(4)} (±${Math.round(l.accuracy)} m) in ${Math.round(performance.now() - started)} ms`);
    } catch (e) {
      setState(`Couldn't: ${(e as Error).message}`);
    }
  }
  return (
    <div className="space-y-3">
      <button className={button} onClick={locate}>
        Locate
      </button>
      {state && <p className={`${card} text-sm`}>{state}</p>}
    </div>
  );
}

function MotionDemo() {
  const [fps, setFps] = useState(0);
  const [jank, setJank] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let prev = last;
    let worst = 0;
    let raf = 0;
    const tick = (t: number) => {
      frames++;
      worst = Math.max(worst, t - prev);
      prev = t;
      if (t - last >= 1000) {
        setFps(Math.round((frames * 1000) / (t - last)));
        setJank(Math.round(worst));
        frames = 0;
        worst = 0;
        last = t;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="space-y-4">
      <div className="relative h-16 overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-900">
        <div className="absolute top-4 left-0 size-8 rounded-full bg-brand" style={{ animation: "slide 1.6s ease-in-out infinite alternate" }} />
        <style>{"@keyframes slide { from { transform: translateX(8px) } to { transform: translateX(calc(100vw - 88px)) } }"}</style>
      </div>
      <p className={`${card} text-sm`}>
        <strong className="text-2xl">{fps}</strong> frames per second · slowest frame {jank} ms
      </p>
      <button
        className={subtle}
        onClick={() => {
          // Blocks the main thread for 400 ms: JavaScript work stalls JS-driven animation (the CSS dot keeps going).
          setBusy(true);
          setTimeout(() => {
            const end = performance.now() + 400;
            while (performance.now() < end);
            setBusy(false);
          }, 50);
        }}
      >
        {busy ? "Busy…" : "Block JavaScript for 0.4 s"}
      </button>
    </div>
  );
}

function OfflineDemo() {
  const [online, setOnline] = useState(navigator.onLine);
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    addEventListener("online", update);
    addEventListener("offline", update);
    return () => {
      removeEventListener("online", update);
      removeEventListener("offline", update);
    };
  }, []);
  async function trySave() {
    try {
      await lineform.data.set("ratings", "offline-probe", { at: new Date().toISOString() });
      setResult("Saved to Lineform.");
    } catch (e) {
      setResult(`Didn't save: ${(e as Error).message}`);
    }
  }
  return (
    <div className="space-y-3">
      <p className={`${card} text-sm`}>
        The phone says you're <strong>{online ? "online" : "offline"}</strong>.
      </p>
      <button className={subtle} onClick={trySave}>
        Try saving something
      </button>
      {result && <p className="text-sm text-slate-500">{result}</p>}
    </div>
  );
}

function UpdateDemo() {
  return (
    <p className={`${card} text-sm`}>
      You're on <strong>version {lineform.app.deploymentNumber}</strong>.{" "}
      {/* Changed in each published version so the update is visible. */}
      <span className="text-slate-500">Message from this version: "first build".</span>
    </p>
  );
}

function PressDemo() {
  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="mb-1 text-sm font-medium text-slate-500">Lineform's default</p>
        <p>Long-press me. Like a native app, nothing gets selected and no Copy / Look Up menu appears.</p>
      </div>
      <div className={`${card} select-text`}>
        <p className="mb-1 text-sm font-medium text-slate-500">Opted in with select-text</p>
        <p>An app can make text like this copyable on purpose: 1600 Lavaca St, Austin.</p>
      </div>
    </div>
  );
}

function ControlsDemo() {
  const toast = useToast();
  const [on, setOn] = useState(true);
  const [size, setSize] = useState<"s" | "m" | "l">("m");
  const [count, setCount] = useState(2);
  const [refreshed, setRefreshed] = useState(0);
  return (
    <PullToRefresh onRefresh={() => new Promise((r) => setTimeout(() => (setRefreshed((n) => n + 1), r(null)), 900))}>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
          <span>Notifications</span>
          <Toggle checked={on} onChange={setOn} label="Notifications" />
        </div>
        <div className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
          <span className="text-sm text-slate-500">Size</span>
          <Segmented label="Size" value={size} onChange={setSize} options={[{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }]} />
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
          <span>Coffees today: {count}</span>
          <Stepper value={count} onChange={setCount} min={0} max={9} label="Coffees" />
        </div>
        <button className={subtle} onClick={() => toast("Saved", { action: { label: "Undo", onAction: () => toast("Undone") } })}>
          Show a toast
        </button>
        <p className="text-sm text-slate-500">Pulled to refresh {refreshed}×.</p>
      </div>
    </PullToRefresh>
  );
}

function DarkDemo() {
  const [dark, setDark] = useState(matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setDark(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return (
    <p className={`${card} text-sm`}>
      This app is in <strong>{dark ? "dark" : "light"}</strong> mode right now.
    </p>
  );
}
