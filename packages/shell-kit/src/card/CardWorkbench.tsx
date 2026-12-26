import type { Manifest } from "@lineform/contracts";
import { useEffect, useState } from "react";
import { CardFrame } from "./CardFrame";
import { emptyCardData } from "./document";

// The card workbench (ADR-029): the app's card at both library sizes, from test data or no data, updated on every
// build, with problems shown. Shared by the web editor and the desktop app; each passes how to load data.

const STARTER = `import type { CardProps, Doc } from "@lineform/card";

// The library shows this at 350×236 (wide) or 167×196 (small). Nothing in it can be tapped.
export default function Card({ data, size }: CardProps<{ items: Doc<{ text: string }>[] | null }>) {
  const items = data.items ?? [];
  return (
    <div className="flex h-full flex-col justify-end bg-gradient-to-br from-sky-400 to-indigo-600 p-4 text-white">
      <p className="text-4xl font-bold">{items.length}</p>
      <p className="truncate">{items[0]?.text ?? "Nothing yet"}</p>
    </div>
  );
}`;

export function CardWorkbench(props: {
  /** card.html from the latest build, or null when the app has no src/card.tsx. */
  html: string | null;
  /** Where to load card.html from instead of inlining it (desktop: its preview server). */
  src?: string;
  manifest: Manifest | null;
  /** The card's data from test data (the preview session). */
  loadData: () => Promise<Record<string, unknown>>;
  me: string;
  appName: string;
  /** Changes on every build, to reload the data. */
  rev: number;
  dark?: boolean;
}) {
  const { html, src, manifest, loadData, me, appName, rev, dark } = props;
  const [mode, setMode] = useState<"test" | "empty">("test");
  const [data, setData] = useState<unknown>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!html) return;
    let stale = false;
    setProblem(null);
    if (mode === "empty") setData(emptyCardData(manifest));
    else
      loadData().then(
        (d) => !stale && setData(d),
        (e: Error) => !stale && setProblem(`Couldn't load test data: ${e.message}`),
      );
    return () => {
      stale = true;
    };
  }, [html, manifest, mode, rev, loadData]);

  const muted = dark ? "#9a9aa6" : "#6b6b76";
  const panel = dark ? "#1b1b1f" : "#f1f1f4";
  const report = (r: { ok: boolean; error?: string }) => setProblem(r.ok ? null : (r.error ?? "The card failed"));

  if (!html) {
    return (
      <div style={{ padding: 20, color: dark ? "#ddd" : "#333", fontSize: 13, lineHeight: 1.5, overflow: "auto", height: "100%", boxSizing: "border-box" }}>
        <p style={{ margin: "0 0 8px", fontWeight: 600, fontSize: 15 }}>{appName} has no card yet</p>
        <p style={{ margin: "0 0 12px", color: muted }}>
          The library shows a snapshot of the app until it has one. A card is a small picture you draw with React and Tailwind, like a widget: whose turn it is tonight,
          what's overdue, the latest post, stores on a map. Add <code>src/card.tsx</code>:
        </p>
        <pre style={{ background: panel, padding: 12, borderRadius: 8, overflow: "auto", fontSize: 12, margin: "0 0 12px" }}>{STARTER}</pre>
        <p style={{ margin: "0 0 6px", color: muted }}>and say what it reads in lineform.json:</p>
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
      {problem && (
        <div role="alert" style={{ width: 350, boxSizing: "border-box", background: dark ? "#3a1d1d" : "#fef2f2", color: dark ? "#fecaca" : "#991b1b", border: `1px solid ${dark ? "#7f1d1d" : "#fecaca"}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, whiteSpace: "pre-wrap" }}>
          <strong style={{ display: "block", marginBottom: 2 }}>The card has a problem{mode === "empty" ? " with no data" : ""}</strong>
          {problem}
        </div>
      )}
      {data !== null && (
        <>
          <figure style={{ margin: 0 }}>
            <CardFrame html={html} src={src && `${src}?rev=${rev}`} data={data} size="wide" me={me} onResult={report} />
            <figcaption style={{ fontSize: 11, color: muted, marginTop: 6, textAlign: "center" }}>Wide, 350×236: when it's the app you used last</figcaption>
          </figure>
          <figure style={{ margin: 0 }}>
            <CardFrame html={html} src={src && `${src}?rev=${rev}`} data={data} size="small" me={me} onResult={report} />
            <figcaption style={{ fontSize: 11, color: muted, marginTop: 6, textAlign: "center" }}>Small, 167×196</figcaption>
          </figure>
        </>
      )}
    </div>
  );
}
