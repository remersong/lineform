// One household per group: "shared" means the people in it, and "edit": "anyone" lets any of them pass a chore on.
import { lineform, type Doc } from "@lineform/sdk";
import { useMembers, useQuery } from "@lineform/sdk/react";

export type Chore = { name: string; turn: string }; // turn: the id of the person who's next

export const useChores = () => useQuery<Chore>("chores", { orderBy: "createdAt" });
export const addChore = (name: string) => lineform.data.insert<Chore>("chores", { name, turn: lineform.user.id });
export const removeChore = (chore: Doc<Chore>) => lineform.data.remove("chores", chore.id);

/** The people in this household, and a function that passes a chore to the next one. */
export function useHousehold() {
  const people = useMembers() ?? [];
  const passOn = (chore: Doc<Chore>) => {
    const now = people.findIndex((p) => p.id === chore.turn); // -1 if they left: goes to the first person
    const next = people[(now + 1) % people.length];
    return next && lineform.data.update<Chore>("chores", chore.id, { turn: next.id });
  };
  return { people, passOn };
}
