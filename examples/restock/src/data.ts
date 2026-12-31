import { lineform, type Doc } from "@lineform/sdk";
import { useQuery } from "@lineform/sdk/react";

export type Item = { name: string; room: string; low: boolean };
export type Cleaner = { name: string; pin: string };

export const useItems = () => useQuery<Item>("items", { orderBy: "name", limit: 100 });
/** Cleaners aren't open to guests, so don't ask as one. */
export const useCleaners = () => useQuery<Cleaner>("cleaners", { orderBy: "name", limit: 100 });

export const addItem = (item: Omit<Item, "low">) => lineform.data.insert("items", { ...item, low: false });
export const setLow = (id: string, low: boolean) => lineform.data.update<Item>("items", id, { low });
export const removeItem = (id: string) => lineform.data.remove("items", id);

/** Six digits: Lineform limits wrong tries, and longer than four makes guessing hopeless. */
const newPin = () => String(100_000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900_000));
export async function addCleaner(name: string) {
  const taken = new Set((await lineform.data.query<Cleaner>("cleaners", { limit: 100 })).items.map((c) => c.pin));
  let pin = newPin();
  while (taken.has(pin)) pin = newPin();
  return lineform.data.insert("cleaners", { name, pin });
}
export async function removeCleaner(id: string) {
  const res = await lineform.server.fetch(`/cleaners/${id}`, { method: "DELETE" });
  if (!res.ok) throw new Error("That didn’t save");
}

export function byRoom(items: Doc<Item>[]) {
  const rooms = new Map<string, Doc<Item>[]>();
  for (const i of items) rooms.set(i.room, [...(rooms.get(i.room) ?? []), i]);
  return [...rooms].sort(([a], [b]) => a.localeCompare(b));
}
