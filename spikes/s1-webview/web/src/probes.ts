// Each probe answers one S1 question. Results are posted to the native harness, which prints them.

// Must match connect-src in the harness CSP. httpbin echoes Origin and answers CORS preflights.
const ALLOWED_URL = "https://httpbin.org/anything/s1";
const BLOCKED_URL = "https://example.com/";

type ProbeResult = { ok: true; value: unknown } | { ok: false; error: string };

async function probe(fn: () => unknown): Promise<ProbeResult> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// "before" is what this origin saw prior to writing its own id. Another app's id here means storage is shared.
function localStorageProbe(appId: string) {
  const before = localStorage.getItem("s1-owner");
  if (!before) localStorage.setItem("s1-owner", appId);
  return { before };
}

function indexedDBProbe(appId: string) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("s1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("kv");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("kv", "readwrite");
      const store = tx.objectStore("kv");
      let before: unknown = null;
      const get = store.get("owner");
      get.onsuccess = () => {
        before = get.result ?? null;
        if (!before) store.put(appId, "owner");
      };
      tx.oncomplete = () => {
        db.close();
        resolve({ before });
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

// Mirrors what the SDK will do: bearer auth + JSON body, which forces a CORS preflight.
async function fetchAllowedProbe(appId: string) {
  const res = await fetch(ALLOWED_URL, {
    method: "POST",
    headers: { Authorization: "Bearer s1-test", "Content-Type": "application/json" },
    body: JSON.stringify({ appId }),
  });
  const body = (await res.json()) as { headers?: Record<string, string> };
  return { status: res.status, originSentToServer: body.headers?.Origin ?? null };
}

async function fetchBlockedProbe() {
  const res = await fetch(BLOCKED_URL, { mode: "no-cors" });
  return { type: res.type, note: "NOT BLOCKED by CSP" };
}

function evalProbe() {
  (0, eval)("1 + 1");
  return "eval allowed (CSP not enforcing script-src)";
}

export async function runProbes() {
  const violations: string[] = [];
  document.addEventListener("securitypolicyviolation", (e) => {
    violations.push(`${e.effectiveDirective} ${e.blockedURI}`);
  });

  const appId = location.hostname;
  const result: Record<string, unknown> = {
    appId,
    href: location.href,
    origin: location.origin,
    isSecureContext: window.isSecureContext,
    hasCryptoSubtle: typeof crypto !== "undefined" && !!crypto.subtle,
    hasServiceWorker: "serviceWorker" in navigator,
    jsStartToProbesMs: Math.round(performance.now()),
  };
  result.localStorage = await probe(() => localStorageProbe(appId));
  result.indexedDB = await probe(() => indexedDBProbe(appId));
  result.fetchAllowed = await probe(() => fetchAllowedProbe(appId));
  result.fetchBlocked = await probe(fetchBlockedProbe);
  result.eval = await probe(evalProbe);

  // Violation events are dispatched asynchronously.
  await new Promise((r) => setTimeout(r, 100));
  result.cspViolations = violations;
  return result;
}
