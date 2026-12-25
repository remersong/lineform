import { useCallback, useEffect, useRef, useState } from "react";
import type { Doc, EuclidError, Member, Query } from "./client";
import { euclid } from "./index";

/** Whether the shell handshake has finished (or failed). */
export function useEuclid() {
  const [state, setState] = useState<{ ready: boolean; error: EuclidError | null }>({ ready: euclid.isReady, error: null });
  useEffect(() => {
    let live = true;
    euclid.ready().then(
      () => live && setState({ ready: true, error: null }),
      (error: EuclidError) => live && setState({ ready: false, error }),
    );
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/**
 * Runs a query once Euclid is ready, and again whenever this app writes to the collection.
 * Pass `null` as the query to skip it.
 */
export function useQuery<T = Record<string, unknown>>(collection: string, query: Query | null = {}) {
  const { ready, error: readyError } = useEuclid();
  const [state, setState] = useState<{ data?: Doc<T>[]; nextCursor?: string; loading: boolean; error: EuclidError | null }>({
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
      const page = await euclid.data.query<T>(collection, JSON.parse(key) as Query);
      if (ticket === latest.current) setState({ data: page.items, nextCursor: page.nextCursor, loading: false, error: null });
    } catch (error) {
      if (ticket === latest.current) setState((s) => ({ ...s, loading: false, error: error as EuclidError }));
    }
  }, [ready, collection, key]);

  useEffect(() => {
    run();
    // Coming back to the app: data may have changed elsewhere (another device, someone you share with, a reminder's
    // lock-screen action).
    const onShow = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", onShow);
    const unsubscribe = euclid.data.subscribe(collection, run);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      unsubscribe();
    };
  }, [collection, run]);

  return { ...state, error: state.error ?? readyError, loading: state.loading && !readyError, refetch: run };
}

/** Everyone in this app; refreshes when the app comes back to the screen (someone may have joined). */
export function useMembers() {
  const { ready } = useEuclid();
  const [members, setMembers] = useState<Member[] | null>(null);
  useEffect(() => {
    if (!ready) return;
    const load = () => euclid.members().then(setMembers, () => {});
    load();
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [ready]);
  return members;
}
