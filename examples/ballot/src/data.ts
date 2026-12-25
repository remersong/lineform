// Ballot's data layer: everything goes through the app's server (server/index.ts), which counts the private votes.
import { euclid } from "@euclid/sdk";
import { useCallback, useEffect, useState } from "react";

export type PollView = {
  id: string;
  question: string;
  options: string[];
  closed: boolean;
  askedBy: string;
  createdAt: string;
  canManage: boolean;
  voters: number;
  myChoice: number | null;
  /** Votes per option, once you've voted or the poll is closed; null before. */
  results: number[] | null;
};

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await euclid.server.fetch(path, {
    method: init.method ?? "GET",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message ?? json?.error?.message ?? "Something went wrong");
  return json as T;
}

export const createPoll = (question: string, options: string[]) => call<PollView>("/polls", { method: "POST", body: { question, options } });
export const vote = (id: string, choice: number) => call<PollView>(`/polls/${id}/vote`, { method: "POST", body: { choice } });
export const closePoll = (id: string) => call<PollView>(`/polls/${id}/close`, { method: "POST" });
export const deletePoll = (id: string) => call<void>(`/polls/${id}`, { method: "DELETE" });

/** All polls, newest first. `replace` swaps in one poll after voting or closing, without a refetch. */
export function usePolls() {
  const [polls, setPolls] = useState<PollView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(
    () =>
      call<PollView[]>("/polls").then(
        (p) => (setPolls(p), setError(null)),
        (e: Error) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    euclid.ready().then(refresh);
    const onShow = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [refresh]);
  const replace = (p: PollView) => setPolls((all) => all?.map((x) => (x.id === p.id ? p : x)) ?? null);
  const remove = (id: string) => setPolls((all) => all?.filter((x) => x.id !== id) ?? null);
  const add = (p: PollView) => setPolls((all) => [p, ...(all ?? [])]);
  return { polls, error, refresh, replace, remove, add };
}
