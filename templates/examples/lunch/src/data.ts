// "everyone" (the default): one list for everyone who has the app. Votes go through the server.
import { lineform } from "@lineform/sdk";
import { useLive, useQuery } from "@lineform/sdk/react";
import { format } from "date-fns";
import { useCallback, useEffect, useState } from "react";

export type Place = { name: string };
export const today = () => format(new Date(), "yyyy-MM-dd");

export const usePlaces = () => useQuery<Place>("places", { orderBy: "name" });
export const addPlace = (name: string) => lineform.data.insert<Place>("places", { name });

/** Your own vote today: "private" only ever returns yours. */
export const useMyVote = () => useQuery<{ placeId: string }>("votes", { where: { date: today() } }).data?.[0]?.placeId;

export function useTotals() {
  const [totals, setTotals] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    const res = await lineform.server.fetch(`/totals/${today()}`);
    if (res.ok) setTotals(await res.json());
  }, []);
  useEffect(() => void load(), [load]);
  useLive(["votes"], load); // again whenever anyone votes
  return totals;
}

export async function vote(placeId: string) {
  const res = await lineform.server.fetch("/vote", { method: "POST", body: JSON.stringify({ placeId, date: today() }) });
  if (!res.ok) throw new Error(((await res.json()) as { message?: string }).message ?? "Couldn't save your vote");
}
