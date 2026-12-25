import type { Card, Manifest } from "@euclid/contracts";
import { useEffect, useState } from "react";
import { CardView } from "./CardView";
import { emptyCardData, runCard } from "./run";

// The card workbench (ADR-029): the app's card at both library sizes, from test data or no data, updated on every
// build, with problems in plain words. Shared by the web editor and the desktop app; each passes how to load data.

const STARTER = `/** @jsxImportSource @euclid/card */
import { Card, Title, Caption, type CardInput, type Doc } from "@euclid/card";

export default function card({ data }: CardInput<{ items: Doc<{ text: string }>[] | null }>) {
  const items = data.items ?? [];
  return (
    <Card>
      <Title>{items.length ? \`\${items.length} items\` : "Nothing yet"}</Title>
      <Caption tone="muted">{items[0]?.text ?? "Add your first one"}</Caption>
    </Card>
  );
}`;

type Result = { wide: Card | null; small: Card | null; error: string | null };

export function CardWorkbench(props: {
  /** card.js from the latest build, or null when the app has no src/card.tsx. */
  script: string | null;
  manifest: Manifest | null;
  /** The card's data from test data (the preview session). */
  loadData: () => Promise<Record<string, unknown>>;
  me: string;
  accent: string;
  appName: string;
  /** Changes on every build, to rerun. */
  rev: number;
  dark?: boolean;
}) {
  const { script, manifest, loadData, me, accent, appName, rev, dark } = props;
  const [mode, setMode] = useState<"test" | "empty">("test");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!script) return setResult(null);
    let stale = false;
    (async () => {
      let data: unknown;
      try {
        data = mode === "empty" ? emptyCardData(manifest) : await loadData();
      } catch (e) {
        if (!stale) setResult({ wide: null, small: null, error: `Couldn't load test data: ${(e as Error).message}` });
        return;
      }
      const [wide, small] = await Promise.all([runCard(script, { data, me, size: "wide" }), runCard(script, { data, me, size: "small" })]);
      if (stale) return;
      const error = !wide.ok ? wide.error : !small.ok ? small.error : null;
      setResult({ wide: wide.ok ? wide.card : null, small: small.ok ? small.card : null, error });
    })();
    return () => {
      stale = true;
    };
  }, [script, manifest, mode, rev, me, loadData]);

  const muted = dark ? "#9a9aa6" : "#6b6b76";
  const panel = dark ? "#1b1b1f" : "#f1f1f4";

  if (!script) {
    return (
      <div style={{ padding: 20, color: dark ? "#ddd" : "#333", fontSize: 13, lineHeight: 1.5, overflow: "auto", height: "100%", boxSizing: "border-box" }}>
        <p style={{ margin: "0 0 8px", fontWeight: 600, fontSize: 15 }}>{appName} has no card yet</p>
        <p style={{ margin: "0 0 12px", color: muted }}>
          The library shows a snapshot of the app until it has one. A card shows what matters right now: today's dose, what's overdue, the latest message.
          Add <code>src/card.tsx</code>:
        </p>
        <pre style={{ background: panel, padding: 12, borderRadius: 8, overflow: "auto", fontSize: 12, margin: "0 0 12px" }}>{STARTER}</pre>
        <p style={{ margin: "0 0 6px", color: muted }}>and say what it reads in euclid.json:</p>
        <pre style={{ background: panel, padding: 12, borderRadius: 8, overflow: "auto", fontSize: 12, margin: 0 }}>{`"card": { "data": { "items": { "collection": "items", "orderBy": "-createdAt", "limit": 5 } } }`}</pre>
      </div>
    );
  }

  return (
    <div style={{ height: "100%", overflow: "auto", padding: 20, boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 16, alignItems: "center" }}>
      <div role="radiogroup" aria-label="Card data" style={{ display: "flex", gap: 4, padding: 3, borderRadius: 999, background: panel, fontSize: 12, fontWeight: 600 }}>
        {(["test", "empty"] as const).map((m) => (
          <button
            key={m}
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            style={{ border: 0, cursor: "pointer", padding: "5px 12px", borderRadius: 999, background: mode === m ? (dark ? "#333" : "#fff") : "transparent", color: mode === m ? (dark ? "#fff" : "#111") : muted, boxShadow: mode === m ? "0 1px 2px rgba(0,0,0,0.15)" : undefined }}
          >
            {m === "test" ? "Test data" : "No data"}
          </button>
        ))}
      </div>
      {result?.error && (
        <div role="alert" style={{ width: 350, boxSizing: "border-box", background: dark ? "#3a1d1d" : "#fef2f2", color: dark ? "#fecaca" : "#991b1b", border: `1px solid ${dark ? "#7f1d1d" : "#fecaca"}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, whiteSpace: "pre-wrap" }}>
          <strong style={{ display: "block", marginBottom: 2 }}>The card has a problem{mode === "empty" ? " with no data" : ""}</strong>
          {result.error}
        </div>
      )}
      {result?.wide && (
        <figure style={{ margin: 0 }}>
          <CardView card={result.wide} accent={accent} size="wide" dark={dark} />
          <figcaption style={{ fontSize: 11, color: muted, marginTop: 6, textAlign: "center" }}>Big: when it's the app you used last</figcaption>
        </figure>
      )}
      {result?.small && (
        <figure style={{ margin: 0 }}>
          <CardView card={result.small} accent={accent} size="small" dark={dark} />
          <figcaption style={{ fontSize: 11, color: muted, marginTop: 6, textAlign: "center" }}>Small</figcaption>
        </figure>
      )}
      {!result && <p style={{ color: muted, fontSize: 13 }}>Running the card…</p>}
    </div>
  );
}
