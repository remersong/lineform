// One dog, looked after by everyone in the app. What the dog wants is worked out from the log, never saved.
import { lineform, type Doc } from "@lineform/sdk";
import { useMembers, useQuery } from "@lineform/sdk/react";
import { useEffect, useState } from "react";
import type { Dog, Entry, Kind } from "./mood";

export * from "./mood";

/** The time, moving on once a minute, so the dog gets hungry while you watch. */
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function useDog() {
  const dogs = useQuery<Dog>("dogs", { limit: 1 });
  const log = useQuery<Entry>("log", { orderBy: "-at", limit: 60 });
  const people = useMembers();
  const who = (id: string) => {
    const p = people?.find((x) => x.id === id);
    return p?.isYou ? "you" : (p?.name.split(" ")[0] ?? "someone");
  };
  return { dog: dogs.data?.[0], log: log.data ?? [], loading: dogs.loading || log.loading, error: dogs.error ?? log.error, who };
}

export const add = (kind: Kind) => lineform.data.insert<Entry>("log", { kind, at: new Date().toISOString() });
export const undo = (e: Doc<Entry>) => lineform.data.remove("log", e.id);
export const rename = (dog: Doc<Dog> | undefined, name: string) => (dog ? lineform.data.update("dogs", dog.id, { name }) : lineform.data.set("dogs", "dog", { name }));
