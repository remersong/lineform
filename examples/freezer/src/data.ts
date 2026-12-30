// One freezer, shared by everyone in the app. Anyone can take anything out.
import { lineform, type Doc } from "@lineform/sdk";
import { useQuery } from "@lineform/sdk/react";
import type { Item } from "./items";

export const useItems = () => useQuery<Item>("items", { orderBy: "createdAt", limit: 100 });
export const putIn = (item: Omit<Item, "at">) => lineform.data.insert<Item>("items", { ...item, at: new Date().toISOString() });

/** Takes one out. The last one takes the item with it. */
export const takeOne = (i: Doc<Item>) => (i.count > 1 ? lineform.data.increment("items", i.id, { count: -1 }) : lineform.data.remove("items", i.id));
/** `was` is the item before one was taken. */
export async function putBack(was: Doc<Item>) {
  const { name, kind, count, color, at } = was;
  if (count > 1) await lineform.data.increment("items", was.id, { count: 1 });
  else await lineform.data.set<Item>("items", was.id, { name, kind, count, color, at });
}
