// The first thing someone sees when their old list is waiting for them: one tap brings it in.
import { useToast } from "@lineform/ui";
import { useEffect, useState } from "react";
import { useMarquee } from "../App";
import { bringIn, starterWaiting, type Waiting } from "../data";
import { Bar, Empty, GoldButton } from "../ui";

export function useStarter() {
  const { entries } = useMarquee();
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const loaded = !!entries.items;
  useEffect(() => {
    if (loaded) starterWaiting().then(setWaiting, () => {});
  }, [loaded]);
  // Offered to someone starting fresh, or to finish one that was interrupted.
  const show = !!waiting && (waiting.started || entries.items?.length === 0);
  return { waiting: show ? waiting : null, finished: () => setWaiting(null) };
}

export function StarterCard({ waiting, onDone }: { waiting: Waiting; onDone: () => void }) {
  const { entries, change, openSearch } = useMarquee();
  const toast = useToast();
  const [done, setDone] = useState<number | null>(null);
  const go = async () => {
    setDone(0);
    try {
      const people = await bringIn(entries.items ?? [], setDone);
      change({ people });
      toast(`${waiting.count} titles are in`);
      onDone();
    } catch (e) {
      setDone(null);
      toast((e as Error).message);
    }
  };
  if (done !== null) {
    return (
      <Empty title="Bringing in your list" text={`${done} of ${waiting.count}. Keep Marquee open for a moment.`} action={<Bar value={done / waiting.count} className="mx-auto w-56" />} />
    );
  }
  return (
    <Empty
      title={waiting.started ? "Your list isn't all here yet" : `Is this your list, ${waiting.name}?`}
      text={waiting.started ? "It stopped partway. Pick up where it left off." : `${waiting.count} shows and movies from your spreadsheet are ready, with who you watched them with and where you left off.`}
      action={
        <div className="mx-auto w-64 space-y-2">
          <GoldButton onClick={go}>{waiting.started ? "Finish bringing it in" : "Yes, bring it in"}</GoldButton>
          {!waiting.started && <button onClick={() => openSearch()} className="h-11 w-full text-[16px] font-semibold text-gold">No, start fresh</button>}
        </div>
      }
    />
  );
}
