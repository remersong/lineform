// esbuild-wasm's in-thread mode (`worker: false`) passes every JS↔Go message through setTimeout(fn, 0).
// Runtimes clamp that to ≥1 ms, and a build makes ~10k plugin round-trips, so builds spend seconds waiting.
// Run zero-delay timers as microtasks instead. Timers with a real delay are untouched.
export function installFastZeroTimers() {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const ours = new WeakSet<object>();
  const cancelled = new WeakSet<object>();

  globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
    if (ms && ms > 0) return realSetTimeout(fn, ms, ...args);
    const handle = {};
    ours.add(handle);
    queueMicrotask(() => {
      if (!cancelled.has(handle)) fn(...args);
    });
    return handle;
  }) as typeof setTimeout;

  globalThis.clearTimeout = ((handle?: unknown) => {
    if (handle && typeof handle === "object" && ours.has(handle)) cancelled.add(handle);
    else realClearTimeout(handle as Parameters<typeof clearTimeout>[0]);
  }) as typeof clearTimeout;
}
