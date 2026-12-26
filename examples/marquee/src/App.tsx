import { useEuclid } from "@euclid/sdk/react";
import { Navigator, TabBar, ToastProvider, useNavigator } from "@euclid/ui";
import { BookOpen, LibraryBig, Tv } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useEntries, useWatches } from "./data";
import { Diary } from "./screens/Diary";
import { Library } from "./screens/Library";
import { SearchSheet } from "./screens/Search";
import { UpNext } from "./screens/UpNext";

type Marquee = { entries: ReturnType<typeof useEntries>; watches: ReturnType<typeof useWatches>; openSearch: () => void };
const MarqueeContext = createContext<Marquee | null>(null);
export const useMarquee = () => useContext(MarqueeContext)!;

export function App() {
  const { ready, error } = useEuclid();
  if (error) return <p className="p-6 text-red-400">{error.message}</p>;
  if (!ready) return null;
  return (
    <ToastProvider>
      <Provider>
        <div style={{ height: "100dvh" }}>
          <Navigator bar={false}>
            <Tabs />
          </Navigator>
        </div>
      </Provider>
    </ToastProvider>
  );
}

function Provider({ children }: { children: ReactNode }) {
  const entries = useEntries();
  const watches = useWatches();
  const [searching, setSearching] = useState(false);
  return (
    <MarqueeContext.Provider value={{ entries, watches, openSearch: () => setSearching(true) }}>
      {children}
      <SearchSheet open={searching} onClose={() => setSearching(false)} />
    </MarqueeContext.Provider>
  );
}

type Tab = "next" | "library" | "diary";

function Tabs() {
  const [tab, setTab] = useState<Tab>("next");
  const nav = useNavigator();
  return (
    <>
      {tab === "next" && <UpNext />}
      {tab === "library" && <Library />}
      {tab === "diary" && <Diary />}
      {/* Pushed screens cover the tabs; the bar only belongs to the top level. */}
      {!nav.canGoBack && (
        <TabBar
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "next", label: "Up next", icon: <Tv size={22} /> },
            { id: "library", label: "Library", icon: <LibraryBig size={22} /> },
            { id: "diary", label: "Diary", icon: <BookOpen size={22} /> },
          ]}
        />
      )}
    </>
  );
}
