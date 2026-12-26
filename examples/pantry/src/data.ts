// Pantry's data. Each household is a group ("sharing": "groups" in lineform.json): its own list, its own people. The
// SDK only ever sees the group this session is in, so there's nothing here about households at all.
//
//   items  "shared", "edit": "anyone": everyone in the household sees the list, ticks things off and removes them, not
//          just whoever added them.
import { lineform, type Doc } from "@lineform/sdk";
import { useQuery } from "@lineform/sdk/react";

export type Item = { name: string; got: boolean };

/** Still to get first, then what's in the basket. Live: updates when anyone in the household changes it. */
export function useItems() {
  return useQuery<Item>("items", { orderBy: "-createdAt", limit: 100 });
}

export const addItem = (name: string) => lineform.data.insert<Item>("items", { name, got: false });
export const toggleItem = (item: Doc<Item>) => lineform.data.update("items", item.id, { got: !item.got });
export const removeItem = (item: Doc<Item>) => lineform.data.remove("items", item.id);
/** Clears everything ticked off, for after the shop. */
export const clearGot = (items: Doc<Item>[]) => Promise.all(items.map(removeItem));
