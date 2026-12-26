import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { runProbes } from "./probes";

declare global {
  interface Window {
    webkit?: { messageHandlers?: { lineform?: { postMessage(msg: unknown): void } } };
  }
}

function post(msg: unknown) {
  if (window.webkit?.messageHandlers?.lineform) window.webkit.messageHandlers.lineform.postMessage(msg);
  else console.log(msg);
}

// Sent before React renders so the harness can time cold start separately from the probes.
post({ type: "s1.hello", jsStartMs: Math.round(performance.now()) });

let started = false;

function App() {
  const [result, setResult] = useState<unknown>(null);
  useEffect(() => {
    if (started) return; // StrictMode runs effects twice in dev
    started = true;
    runProbes().then((r) => {
      setResult(r);
      post({ type: "s1.result", payload: r });
    });
  }, []);
  return (
    <main style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, padding: "env(safe-area-inset-top) 12px 12px" }}>
      <h1 style={{ fontSize: 16 }}>S1 probe: {location.hostname}</h1>
      <pre style={{ whiteSpace: "pre-wrap" }}>{result ? JSON.stringify(result, null, 2) : "running…"}</pre>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
