// esbuild-wasm's in-thread mode (`worker: false`) passes every JS↔Go message through setTimeout(fn, 0).
// Runtimes clamp that to ≥1 ms, and a build makes ~10k plugin round-trips, so builds spend seconds waiting
// (spike S2: 8–13 s instead of ~1.7 s). Run zero-delay timers as microtasks instead; real delays are untouched.
export function installFastZeroTimers(g: typeof globalThis = globalThis) {
  const realSetTimeout = g.setTimeout;
  const realClearTimeout = g.clearTimeout;
  const ours = new WeakSet<object>();
  const cancelled = new WeakSet<object>();

  g.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    if (ms && ms > 0) return realSetTimeout(fn, ms, ...args);
    const handle = {};
    ours.add(handle);
    queueMicrotask(() => {
      if (!cancelled.has(handle)) fn(...args);
    });
    return handle;
  }) as typeof setTimeout;

  g.clearTimeout = ((handle?: unknown) => {
    if (handle && typeof handle === "object" && ours.has(handle)) cancelled.add(handle);
    else realClearTimeout(handle as Parameters<typeof clearTimeout>[0]);
  }) as typeof clearTimeout;
}
