import { useLineform } from "@lineform/sdk/react";
import { Navigator, TabBar, ToastProvider, useNavigator } from "@lineform/ui";
import { BookOpen, LibraryBig, Tv } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { Doc } from "@lineform/sdk";
import { useEntries, usePrefs, useWatches, type Entry } from "./data";
import { Diary } from "./screens/Diary";
import { Library } from "./screens/Library";
import { SearchSheet } from "./screens/Search";
import { UpNext } from "./screens/UpNext";

/** What search opens for: anything (maybe already typed), or finding the right one for a title you have. */
export type Searching = { q?: string; fix?: Doc<Entry> };

type Marquee = { entries: ReturnType<typeof useEntries>; watches: ReturnType<typeof useWatches>; searching: Searching | null; openSearch: (s?: Searching) => void; closeSearch: () => void } & ReturnType<typeof usePrefs>;
const MarqueeContext = createContext<Marquee | null>(null);
export const useMarquee = () => useContext(MarqueeContext)!;

export function App() {
  const { ready, error } = useLineform();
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
  const prefs = usePrefs();
  const [searching, setSearching] = useState<Searching | null>(null);
  return (
    <MarqueeContext.Provider value={{ entries, watches, searching, openSearch: (s = {}) => setSearching(s), closeSearch: () => setSearching(null), ...prefs }}>
      {children}
    </MarqueeContext.Provider>
  );
}

type Tab = "next" | "library" | "diary";

function Tabs() {
  const [tab, setTab] = useState<Tab>("next");
  const nav = useNavigator();
  return (
    <>
      {tab === "next" && <UpNext onSeeAll={() => setTab("library")} />}
      {tab === "library" && <Library />}
      {tab === "diary" && <Diary />}
      {/* Here, inside the navigator, so a result can open its page. */}
      <SearchSheet />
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
