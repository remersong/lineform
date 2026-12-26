// The UI kit's live demos: one small Lineform app, built in the browser once (the editor's live-preview build) and shown
// in a phone-sized frame per component. Each frame picks its demo from <html data-demo="…">.
const APP = String.raw`import { Navigator, PullToRefresh, Screen, Scroll, Segmented, Sheet, Stepper, SwipeRow, TabBar, Toggle, ToastProvider, useNavigator, useToast } from "@lineform/ui";
import { House, Search, User } from "lucide-react";
import { useState, type ReactNode } from "react";

const demo = document.documentElement.dataset.demo;
const Row = ({ children }: { children: ReactNode }) => <div className="flex min-h-12 items-center gap-3 border-b border-black/5 bg-white px-4 py-2.5 last:border-0">{children}</div>;
const Group = ({ children }: { children: ReactNode }) => <div className="overflow-hidden rounded-2xl bg-white">{children}</div>;
const Button = (p: { onClick: () => void; children: ReactNode }) => <button onClick={p.onClick} className="rounded-2xl bg-[#2563eb] px-5 py-3 font-semibold text-white active:opacity-80">{p.children}</button>;

function ScreenDemo() {
  return (
    <Screen className="gap-3 p-4">
      <h1 className="text-[28px] font-bold">Today</h1>
      <p className="text-sm text-slate-500">This part stays put.</p>
      <Scroll>
        <Group>{Array.from({ length: 30 }, (_, i) => <Row key={i}>Entry {i + 1}</Row>)}</Group>
      </Scroll>
      <Button onClick={() => {}}>Add entry</Button>
    </Screen>
  );
}

function SegmentedDemo() {
  const [range, setRange] = useState("week");
  return (
    <div className="space-y-4 p-4">
      <Segmented label="Range" value={range} onChange={setRange} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }]} />
      <p className="text-center text-slate-500">Showing this {range}</p>
    </div>
  );
}

function ToggleDemo() {
  const [a, setA] = useState(true);
  const [b, setB] = useState(false);
  return (
    <div className="p-4">
      <Group>
        <Row><span className="flex-1">Reminders</span><Toggle label="Reminders" checked={a} onChange={setA} /></Row>
        <Row><span className="flex-1">Weekly summary</span><Toggle label="Weekly summary" checked={b} onChange={setB} /></Row>
      </Group>
    </div>
  );
}

function StepperDemo() {
  const [n, setN] = useState(2);
  return (
    <div className="p-4">
      <Group><Row><span className="flex-1">Cups of water: <b>{n}</b></span><Stepper label="Cups" value={n} onChange={setN} min={0} max={12} /></Row></Group>
    </div>
  );
}

function SwipeDemo() {
  const [items, setItems] = useState(["Dishes", "Trash", "Laundry", "Plants"]);
  return (
    <div className="p-4">
      <p className="pb-2 text-sm text-slate-500">Swipe a row left</p>
      <Group>
        {items.map((t) => (
          <SwipeRow key={t} actions={[{ label: "Delete", tone: "destructive", onAction: () => setItems((l) => l.filter((x) => x !== t)) }, { label: "Later", tone: "neutral", onAction: () => {} }]}>
            <Row>{t}</Row>
          </SwipeRow>
        ))}
      </Group>
    </div>
  );
}

function SheetDemo() {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid h-full place-items-center">
      <Button onClick={() => setOpen(true)}>Open sheet</Button>
      <Sheet open={open} onClose={() => setOpen(false)} detents={[0.45, 0.9]} label="Details">
        <div className="space-y-2 p-5">
          <h2 className="text-xl font-bold">Details</h2>
          <p className="text-slate-500">Drag up for more, flick down to close.</p>
        </div>
      </Sheet>
    </div>
  );
}

function Detail({ name }: { name: string }) {
  return <div className="p-5"><h2 className="text-2xl font-bold">{name}</h2><p className="mt-2 text-slate-500">Drag from the left edge to go back.</p></div>;
}
function List() {
  const nav = useNavigator();
  return (
    <div className="p-4">
      <Group>{["Dishes", "Trash", "Plants"].map((m) => <button key={m} onClick={() => nav.push(<Detail name={m} />, { title: m })} className="block w-full text-left"><Row><span className="flex-1">{m}</span><span className="text-slate-300">›</span></Row></button>)}</Group>
    </div>
  );
}
function NavigatorDemo() {
  return <div style={{ height: "100dvh" }}><Navigator title="Chores"><List /></Navigator></div>;
}

function TabBarDemo() {
  const [tab, setTab] = useState<"home" | "search" | "me">("home");
  return (
    <div className="grid h-full place-items-center pb-16 text-slate-500">
      <p className="capitalize">{tab}</p>
      <TabBar value={tab} onChange={setTab} tabs={[{ id: "home", label: "Home", icon: <House size={22} /> }, { id: "search", label: "Search", icon: <Search size={22} /> }, { id: "me", label: "You", icon: <User size={22} /> }]} />
    </div>
  );
}

function ToastButton() {
  const toast = useToast();
  return <Button onClick={() => toast("Chore deleted", { action: { label: "Undo", onAction: () => {} } })}>Delete a chore</Button>;
}
function ToastDemo() {
  return <ToastProvider><div className="grid h-full place-items-center"><ToastButton /></div></ToastProvider>;
}

function PullDemo() {
  const [n, setN] = useState(3);
  return (
    <Screen>
      <Scroll>
        <PullToRefresh onRefresh={() => new Promise((r) => setTimeout(() => { setN((x) => x + 1); r(null); }, 900))}>
          <div className="p-4">
            <p className="pb-2 text-sm text-slate-500">Pull down</p>
            <Group>{Array.from({ length: n }, (_, i) => <Row key={i}>Message {n - i}</Row>)}</Group>
          </div>
        </PullToRefresh>
      </Scroll>
    </Screen>
  );
}

const DEMOS: Record<string, () => ReactNode> = {
  screen: ScreenDemo, segmented: SegmentedDemo, toggle: ToggleDemo, stepper: StepperDemo, swipe: SwipeDemo,
  sheet: SheetDemo, navigator: NavigatorDemo, tabbar: TabBarDemo, toast: ToastDemo, pull: PullDemo,
};

export function App() {
  const Demo = DEMOS[demo ?? ""] ?? ScreenDemo;
  return <Demo />;
}
`;

export const KIT_DEMO_FILES: Record<string, string> = {
  "lineform.json": JSON.stringify({ name: "UI kit", icon: "sparkles", color: "#2563eb", collections: {} }, null, 2),
  "index.html":
    '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n    <title>UI kit</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n',
  "src/main.tsx":
    'import "@lineform/sdk";\nimport { createRoot } from "react-dom/client";\nimport { App } from "./App";\nimport "./index.css";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
  "src/index.css": '@import "tailwindcss";\n\nhtml, body, #root { height: 100%; }\nbody { background: #f2f2f7; color: #0f172a; font-family: system-ui, -apple-system, sans-serif; }\n',
  "src/css.d.ts": 'declare module "*.css";\n',
  "src/App.tsx": APP,
};
