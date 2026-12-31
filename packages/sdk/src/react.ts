import { useCallback, useEffect, useRef, useState } from "react";
import type { Doc, LineformError, Member, Query } from "./client";
import { lineform } from "./index";

/** Whether the shell handshake has finished (or failed). */
export function useLineform() {
  const [state, setState] = useState<{ ready: boolean; error: LineformError | null }>({ ready: lineform.isReady, error: null });
  useEffect(() => {
    let live = true;
    lineform.ready().then(
      () => live && setState({ ready: true, error: null }),
      (error: LineformError) => live && setState({ ready: false, error }),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/**
 * Runs a query once Lineform is ready, and again whenever the collection changes, here or anywhere else (live, ADR-032).
 * Pass `null` as the query to skip it.
 */
export function useQuery<T = Record<string, unknown>>(collection: string, query: Query | null = {}) {
  const { ready, error: readyError } = useLineform();
  const [state, setState] = useState<{ data?: Doc<T>[]; nextCursor?: string; loading: boolean; error: LineformError | null }>({
    loading: true,
    error: null,
  });
  const key = query === null ? null : JSON.stringify(query);
  const latest = useRef(0);

  const run = useCallback(async () => {
    if (!ready || key === null) return;
    const ticket = ++latest.current;
    // Keep showing what's there while refreshing; only the first load counts as loading.
    setState((s) => ({ ...s, loading: s.data === undefined }));
    try {
      const page = await lineform.data.query<T>(collection, JSON.parse(key) as Query);
      if (ticket === latest.current) setState({ data: page.items, nextCursor: page.nextCursor, loading: false, error: null });
    } catch (error) {
      if (ticket === latest.current) setState((s) => ({ ...s, loading: false, error: error as LineformError }));
    }
  }, [ready, collection, key]);

  useEffect(() => {
    run();
    // Coming back to the app: data may have changed elsewhere (another device, someone you share with, a reminder's
    // lock-screen action).
    const onShow = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onShow);
    const unsubscribe = lineform.data.onChange(collection, run);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      unsubscribe();
    };
  }, [collection, run]);

  return { ...state, error: state.error ?? readyError, loading: state.loading && !readyError, refetch: run };
}

export type GuestInfo = { id: string; name: string | null; in: boolean; info: Record<string, unknown> };
/** The guest using the app (`lineform.guest` has what they can do), or null for someone with an account, and until Lineform is ready. */
export function useGuest(): GuestInfo | null {
  const { ready } = useLineform();
  const [, again] = useState(0);
  useEffect(() => lineform.onGuestChange(() => again((n) => n + 1)), []);
  const guest = ready ? lineform.guest : null;
  return guest && { id: guest.id, name: guest.name, in: guest.in, info: guest.info };
}

/** Everyone in this app; refreshes when the app comes back to the screen (someone may have joined). */
export function useMembers() {
  const { ready } = useLineform();
  const [members, setMembers] = useState<Member[] | null>(null);
  useEffect(() => {
    if (!ready) return;
    const load = () => lineform.members().then(setMembers, () => {});
    load();
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    const off = lineform.people.onChange(load);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      off();
    };
  }, [ready]);
  return members;
}

/**
 * Calls `onChange` whenever any of these collections changes, here or anywhere else (live, ADR-032). For data read
 * another way, like through the app's server: `useLive(["polls", "votes"], refresh)`.
 */
export function useLive(collections: string[], onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  const key = collections.join("\0");
  useEffect(() => {
    const offs = key.split("\0").map((c) => lineform.data.onChange(c, () => latest.current()));
    return () => offs.forEach((off) => off());
  }, [key]);
}

