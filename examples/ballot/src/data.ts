// Ballot's data layer: everything goes through the app's server (server/index.ts), which counts the private votes.
// It refetches whenever polls or votes change anywhere, so every screen stays live (ADR-032).
import { lineform } from "@lineform/sdk";
import { useLive } from "@lineform/sdk/react";
import { useCallback, useEffect, useState } from "react";

export type PollView = {
  id: string;
  question: string;
  options: string[];
  multi: boolean;
  named: boolean;
  closesAt: string | null;
  closed: boolean;
  askedBy: string;
  createdAt: string;
  canManage: boolean;
  voters: number;
  /** Who has voted (never what, unless the poll is named). */
  votedBy: string[];
  myChoices: number[] | null;
  /** Votes per option, once you've voted or the poll is closed; null before. */
  results: number[] | null;
  /** Who picked each option, on named polls once results show. */
  pickedBy: string[][] | null;
};

export type NewPoll = { question: string; options: string[]; multi: boolean; named: boolean; closesAt: string | null };

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await lineform.server.fetch(path, {
    method: init.method ?? "GET",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message ?? json?.error?.message ?? "Something went wrong");
  return json as T;
}

export const createPoll = (poll: NewPoll) => call<PollView>("/polls", { method: "POST", body: poll });
export const vote = (id: string, choices: number[]) => call<PollView>(`/polls/${id}/vote`, { method: "POST", body: { choices } });
export const unvote = (id: string) => call<PollView>(`/polls/${id}/vote`, { method: "DELETE" });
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
    lineform.ready().then(refresh);
    const onShow = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [refresh]);
  // Someone voted, asked or closed a poll, on any device: refetch.
  useLive(["polls", "votes"], refresh);
  const replace = (p: PollView) => setPolls((all) => all?.map((x) => (x.id === p.id ? p : x)) ?? null);
  const remove = (id: string) => setPolls((all) => all?.filter((x) => x.id !== id) ?? null);
  const add = (p: PollView) => setPolls((all) => [p, ...(all ?? [])]);
  return { polls, error, refresh, replace, remove, add };
}
