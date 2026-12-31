const RATE_PER_MINUTE = 120;

// Best effort, per Worker instance: slows down a runaway loop, or someone with a guest link making a mess.
const recentCalls = new Map<string, number[]>();
export function rateLimited(key: string, perMinute = RATE_PER_MINUTE, now = Date.now()) {
  const calls = (recentCalls.get(key) ?? []).filter((t) => now - t < 60_000);
  calls.push(now);
  recentCalls.set(key, calls);
  if (recentCalls.size > 10_000) recentCalls.clear();
  return calls.length > perMinute;
}
