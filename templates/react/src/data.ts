// The app's data layer. Each collection is declared in euclid.json with who can see it, and Lineform stores the
// documents, enforces those rules and keeps every screen in sync. Read with the hooks below, write with the
// functions; screens just call them. Logic that needs a server lives in server/index.ts.
//
//   notes  "private": each person sees only their own
//   board  "shared":  everyone in the app sees all of them; people can change only their own
//
// Other access modes: "collect" (everyone adds, only owners and admins see all) and "readonly" (owners and admins
// write, everyone reads). Every document comes back with id, ownerId, createdAt and updatedAt.
import { euclid, type Doc } from "@euclid/sdk";
import { useMembers, useQuery } from "@euclid/sdk/react";
import { useEffect, useState } from "react";

export type Note = { text: string; done?: boolean };
export type Space = "notes" | "board";

/** Newest first. Re-renders when anything in the collection changes. */
export function useNotes(space: Space) {
  return useQuery<Note>(space, { orderBy: "-createdAt", limit: 100 });
}

export const addNote = (space: Space, text: string) => euclid.data.insert<Note>(space, { text });
export const toggleNote = (space: Space, note: Doc<Note>) => euclid.data.update<Note>(space, note.id, { done: !note.done });
export const removeNote = (space: Space, note: Doc<Note>) => euclid.data.remove(space, note.id);

/** Who wrote a document, in words: "You", or their name. */
export function useAuthor() {
  const people = useMembers();
  return (doc: Doc<unknown>) => {
    const p = people?.find((m) => m.id === doc.ownerId);
    return p?.isYou ? "You" : (p?.name ?? "");
  };
}

export const isMine = (doc: Doc<unknown>) => doc.ownerId === euclid.user.id;

/** Totals across everyone, from the app's server (server/index.ts). Refreshes when `version` changes. */
export function useStats(version: unknown) {
  const [stats, setStats] = useState<{ notes: number; board: number } | null>(null);
  useEffect(() => {
    euclid.server.fetch("/stats").then((r) => (r.ok ? r.json() : null)).then(setStats, () => setStats(null));
  }, [version]);
  return stats;
}

