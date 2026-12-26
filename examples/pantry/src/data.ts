// Pantry's data. Each household is a space ("sharing": "spaces" in euclid.json): its own list, its own people. The
// SDK and the server only ever see the space this session is in, so there's nothing here about households at all.
//
//   items  "shared": everyone in the household sees the list. Ticking off and removing go through the server
//          (server/index.ts), so anyone can do them, not just whoever added the item.
import { euclid, type Doc } from "@euclid/sdk";
import { useQuery } from "@euclid/sdk/react";

export type Item = { name: string; got: boolean };

/** Still to get first, then what's in the basket. Live: updates when anyone in the household changes it. */
export function useItems() {
  return useQuery<Item>("items", { orderBy: "-createdAt", limit: 100 });
}

export const addItem = (name: string) => euclid.data.insert<Item>("items", { name, got: false });
export const toggleItem = (item: Doc<Item>) => euclid.server.fetch(`/items/${item.id}/toggle`, { method: "POST" });
export const removeItem = (item: Doc<Item>) => euclid.server.fetch(`/items/${item.id}`, { method: "DELETE" });
export const clearGot = () => euclid.server.fetch("/clear", { method: "POST" });
