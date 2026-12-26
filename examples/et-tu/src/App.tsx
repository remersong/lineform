import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Sheet, ToastProvider } from "@lineform/ui";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Wrap } from "./art";
import { StoreProvider, useStore, type Listed, type LoggedWrap } from "./data";
import "./font.css";
import type { PlaceRef } from "./places";
import { Find, useFinder, type Finder } from "./screens/Find";
import { Friends } from "./screens/Friends";
import { Log } from "./screens/Log";
import { PersonPage } from "./screens/Person";
import { PlacePage } from "./screens/Place";
import { Thread } from "./screens/Thread";

type Tab = "find" | "friends";
/** What's open over the tabs. */
type Over =
  | { kind: "log"; place?: PlaceRef; editing?: LoggedWrap }
  | { kind: "place"; place: PlaceRef; listed?: Listed }
  | { kind: "person"; id: string }
  | { kind: "thread"; wrap: LoggedWrap };
type Nav = { open: (o: Over) => void; close: () => void; go: (t: Tab) => void; finder: Finder };
const NavContext = createContext<Nav | null>(null);
export const useNav = () => useContext(NavContext)!;

export function App() {
  const { ready, error } = useLineform();
  if (error) return <p className="p-6 font-semibold">{error.message}</p>;
  if (!ready) return null;
  return (
    <ToastProvider>
      <Main />
    </ToastProvider>
  );
}

function Main() {
  const store = useStore();
  const finder = useFinder(store);
  const [tab, setTab] = useState<Tab>("find");
  const [over, setOver] = useState<Over | null>(null);
  const waiting = store.runs.some((r) => r.ownerId !== store.me && !store.joinedBy(r.id).includes(store.me));

  // Toasts sit above the bar.
  useEffect(() => document.documentElement.style.setProperty("--lineform-tab-bar", "74px"), []);

  return (
    <StoreProvider value={store}>
      <NavContext.Provider value={{ open: setOver, close: () => setOver(null), go: setTab, finder }}>
        <div className="flex h-dvh flex-col">
          <main className="min-h-0 flex-1">{tab === "find" ? <Find /> : <Friends />}</main>
          <nav role="tablist" className="relative grid shrink-0 grid-cols-[1fr_96px_1fr] bg-ink text-white" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
            <TabButton on={tab === "find"} onClick={() => setTab("find")}>Find</TabButton>
            <button
              onClick={() => {
                lineform.haptics.impact("medium");
                setOver({ kind: "log" });
              }}
              className="relative flex h-[62px] flex-col items-center justify-end pb-2 text-[13px] font-bold active:[&>span]:scale-95"
            >
              <span className="absolute -top-9 grid size-[70px] place-items-center rounded-full bg-parm transition-transform">
                <Wrap size={40} mood={0.8} look={store.person(store.me).look} />
              </span>
              Log
            </button>
            <TabButton on={tab === "friends"} dot={waiting} onClick={() => setTab("friends")}>Friends</TabButton>
          </nav>
        </div>
        <Sheet key={over ? over.kind + ("id" in over ? over.id : "") : "none"} open={!!over} onClose={() => setOver(null)} detents={[over?.kind === "thread" ? 0.72 : 0.93]} label={over ? { log: "Log a wrap", place: "Place", person: "Person", thread: "Comments" }[over.kind] : undefined}>
          {over?.kind === "log" && <Log place={over.place} editing={over.editing} />}
          {over?.kind === "place" && <PlacePage place={over.place} listed={over.listed} />}
          {over?.kind === "person" && <PersonPage id={over.id} />}
          {over?.kind === "thread" && <Thread wrap={over.wrap} />}
        </Sheet>
      </NavContext.Provider>
    </StoreProvider>
  );
}

function TabButton({ on, dot, onClick, children }: { on: boolean; dot?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={() => {
        if (!on) lineform.haptics.selection();
        onClick();
      }}
      className={`h-[62px] font-fat text-[19px] ${on ? "text-white" : "text-white/60"}`}
    >
      <span className="relative">
        {children}
        {dot && <span aria-label="Someone's getting a wrap" className="absolute -right-3 top-0.5 size-2.5 rounded-full bg-parm" />}
      </span>
    </button>
  );
}
