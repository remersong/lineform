import { euclid } from "@euclid/sdk";
import { GripVertical, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

// One hands-on demo per test (see tests.ts). Gestures here are built from pointer events, which is the point:
// that's what a web app has to do where a native app would use UIKit.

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
  const [dragging, setDragging] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  function startReorder(index: number, e: React.PointerEvent) {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(index);
  }
  function moveReorder(e: React.PointerEvent) {
    if (dragging === null || !listRef.current) return;
    const rows = [...listRef.current.children] as HTMLElement[];
    const over = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return e.clientY >= b.top && e.clientY < b.bottom;
    });
    if (over >= 0 && over !== dragging) {
      setItems((list) => {
        const next = [...list];
        const [moved] = next.splice(dragging, 1);
        next.splice(over, 0, moved!);
        return next;
      });
      setDragging(over);
    }
  }

  return (
    <ul ref={listRef} className="-mx-4 border-y border-slate-200 dark:border-slate-800" onPointerMove={moveReorder} onPointerUp={() => setDragging(null)}>
      {items.map((item, i) => (
        <SwipeRow key={item} label={item} lifted={dragging === i} onDelete={() => setItems((l) => l.filter((x) => x !== item))} onGrab={(e) => startReorder(i, e)} />
      ))}
    </ul>
  );
}

function SwipeRow({ label, lifted, onDelete, onGrab }: { label: string; lifted: boolean; onDelete: () => void; onGrab: (e: React.PointerEvent) => void }) {
  const [x, setX] = useState(0);
  const [animate, setAnimate] = useState(true);
  const start = useRef<{ x: number; y: number; base: number; horizontal?: boolean } | null>(null);

  return (
    <li className="relative overflow-hidden border-b border-slate-200 last:border-0 dark:border-slate-800">
      <button onClick={onDelete} className="absolute inset-y-0 right-0 flex w-24 items-center justify-center gap-1 bg-red-600 text-white">
        <Trash2 className="size-4" /> Delete
      </button>
      <div
        style={{ transform: `translateX(${x}px)`, transition: animate ? "transform 220ms ease-out" : "none", touchAction: "pan-y" }}
        className={`relative flex items-center gap-3 bg-white px-4 py-3 dark:bg-[#0b0f14] ${lifted ? "z-10 shadow-lg" : ""}`}
        onPointerDown={(e) => {
          start.current = { x: e.clientX, y: e.clientY, base: x };
          setAnimate(false);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const dx = e.clientX - s.x;
          s.horizontal ??= Math.abs(dx) > 8 ? Math.abs(dx) > Math.abs(e.clientY - s.y) : undefined;
          if (s.horizontal) setX(Math.min(0, Math.max(-120, s.base + dx)));
        }}
        onPointerUp={() => {
          start.current = null;
          setAnimate(true);
          setX((v) => (v < -48 ? -96 : 0));
        }}
        onPointerCancel={() => {
          start.current = null;
          setAnimate(true);
          setX(0);
        }}
      >
        <span className="flex-1">{label}</span>
        <span onPointerDown={(e) => (e.stopPropagation(), onGrab(e))} style={{ touchAction: "none" }} className="p-2 text-slate-400" aria-label={`Reorder ${label}`}>
          <GripVertical className="size-5" />
        </span>
      </div>
    </li>
  );
}

function SheetDemo() {
  const STOPS = [0.15, 0.5, 0.88]; // fraction of screen height covered
  const [open, setOpen] = useState(false);
  const [cover, setCover] = useState(STOPS[1]!);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; cover: number; t: number; lastY: number } | null>(null);

  const h = typeof window !== "undefined" ? window.innerHeight : 800;
  return (
    <>
      <button className={button} onClick={() => (setCover(STOPS[1]!), setOpen(true))}>
        Open sheet
      </button>
      {open && (
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} style={{ background: `rgba(0,0,0,${0.35 * cover})` }}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-4 shadow-2xl dark:bg-slate-900"
            style={{ height: h, transform: `translateY(${h * (1 - cover)}px)`, transition: dragging ? "none" : "transform 320ms cubic-bezier(0.2, 0.9, 0.3, 1.05)", touchAction: "none" }}
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              drag.current = { y: e.clientY, cover, t: performance.now(), lastY: e.clientY };
              setDragging(true);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              setCover(Math.min(0.95, Math.max(0.05, d.cover - (e.clientY - d.y) / h)));
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              setDragging(false);
              if (!d) return;
              const velocity = (e.clientY - d.y) / Math.max(1, performance.now() - d.t); // px/ms, + is down
              if (velocity > 1.2 && cover < STOPS[1]! + 0.05) return setOpen(false);
              const target = velocity > 0.6 ? STOPS.filter((s) => s < cover).pop() : velocity < -0.6 ? STOPS.find((s) => s > cover) : undefined;
              const nearest = STOPS.reduce((a, b) => (Math.abs(b - cover) < Math.abs(a - cover) ? b : a));
              setCover(target ?? nearest);
            }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-600" />
            <h3 className="text-lg font-semibold">A hand-built sheet</h3>
            <p className="mt-2 text-slate-500">Drag between three stops, flick down to close, tap outside to dismiss. Compare with a sheet in Maps.</p>
          </div>
        </div>
      )}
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
    ["Light", () => euclid.haptics.impact("light")],
    ["Heavy", () => euclid.haptics.impact("heavy")],
    ["Tick", () => euclid.haptics.selection()],
    ["Success", () => euclid.haptics.notification("success")],
    ["Warning", () => euclid.haptics.notification("warning")],
    ["Error", () => euclid.haptics.notification("error")],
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
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <label className={`${button} text-center`}>
          Take photo
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <label className={`${subtle} text-center`}>
          Choose photo
          <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      </div>
      {url && <img src={url} alt="" className="w-full rounded-2xl" />}
      {info && <p className="text-sm text-slate-500">{info}</p>}
    </div>
  );
  function pick(file: File | undefined) {
    if (!file) return;
    setUrl(URL.createObjectURL(file));
    setInfo(`${file.type || "image"}, ${(file.size / 1024 / 1024).toFixed(1)} MB. The app got the file; it could upload or resize it.`);
  }
}

function LocationDemo() {
  const [state, setState] = useState<string | null>(null);
  async function locate() {
    setState("Locating…");
    const started = performance.now();
    try {
      const l = await euclid.location.get();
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
      await euclid.data.set("ratings", "offline-probe", { at: new Date().toISOString() });
      setResult("Saved to Euclid.");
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
      You're on <strong>version {euclid.app.deploymentNumber}</strong>.{" "}
      {/* Changed in each published version so the update is visible. */}
      <span className="text-slate-500">Message from this version: "first build".</span>
    </p>
  );
}

function PressDemo() {
  const text = "Long-press me. Mobile websites usually select this text and pop up a Copy / Look Up menu.";
  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="mb-1 text-xs font-medium tracking-wide text-slate-400 uppercase">Default web behavior</p>
        <p>{text}</p>
      </div>
      <div className={`${card} tuned`}>
        <p className="mb-1 text-xs font-medium tracking-wide text-slate-400 uppercase">Tuned with CSS</p>
        <p>{text}</p>
      </div>
    </div>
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
