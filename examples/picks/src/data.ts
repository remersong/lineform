// Picks' data. The app is "connections" (euclid.json): you see your own picks and those of people you're connected with
// in Picks. There's no code for that here; Lineform filters "shared" collections by connection.
//
//   picks  "shared": what each person recommends.
import { euclid, type Doc } from "@euclid/sdk";
import { useMembers, useQuery } from "@euclid/sdk/react";

export const KINDS = [
  { value: "watch", label: "Watch", emoji: "🎬" },
  { value: "read", label: "Read", emoji: "📖" },
  { value: "eat", label: "Eat", emoji: "🍜" },
  { value: "listen", label: "Listen", emoji: "🎧" },
] as const;
export type Kind = (typeof KINDS)[number]["value"];
export type Pick = { kind: Kind; title: string; note?: string };

/** Your picks and your circle's, newest first. Updates live, including when you connect with someone. */
export const usePicks = () => useQuery<Pick>("picks", { orderBy: "-createdAt", limit: 100 });

export const addPick = (pick: Pick) => euclid.data.insert<Pick>("picks", pick);
export const removePick = (pick: Doc<Pick>) => euclid.data.remove("picks", pick.id);

/** Everyone in Picks, split by whether they're in your circle. */
export function useCircle() {
  const people = useMembers();
  const others = people?.filter((p) => !p.isYou) ?? [];
  return {
    people,
    circle: others.filter((p) => p.connection === "connected"),
    waiting: others.filter((p) => p.connection === "incoming"),
    notYet: others.filter((p) => p.connection === "none" || p.connection === "requested"),
    nameOf: (id: string) => {
      const p = people?.find((m) => m.id === id);
      return p?.isYou ? "You" : (p?.name ?? "Someone");
    },
  };
}
