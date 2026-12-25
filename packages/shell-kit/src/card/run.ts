import { parseCard, type Card, type Manifest } from "@euclid/contracts";

// Running a library card (ADR-029) on the web and desktop, the way the hub does: card.js in a worker with no network
// (fetch and friends removed), a one-second limit, and the result validated before anything draws it.

export type CardRun = { ok: true; card: Card } | { ok: false; error: string };

const PIECES = new Set(["text", "stack", "spacer", "pill", "dots", "progress", "list"]);

/** A plain-words problem with a card tree, before the schema's own message (which is precise but terse). */
function explain(value: unknown): string | null {
  if (!value || typeof value !== "object" || (value as { type?: unknown }).type !== "card") return "The card function must return <Card>…</Card>.";
  let count = 0;
  const walk = (list: unknown[], path: string): string | null => {
    for (const [i, n] of list.entries()) {
      count++;
      const node = n as { type?: string; text?: string; children?: unknown[] };
      if (!node || typeof node !== "object" || !node.type) return `${path}[${i}] isn't a card piece. Use the components from "@euclid/card".`;
      if (node.type === "card") return "<Card> can only be the outermost piece.";
      if (!PIECES.has(node.type)) return `"${node.type}" isn't a card piece.`;
      if (node.type === "stack") {
        const inner = walk(node.children ?? [], `${path}[${i}]`);
        if (inner) return inner;
      }
      if ((node.type === "text" || node.type === "pill") && !node.text) return `An empty ${node.type === "pill" ? "Pill" : "text"} at ${path}[${i}]: give it some words or leave it out.`;
    }
    return null;
  };
  const problem = walk((value as { children?: unknown[] }).children ?? [], "children");
  if (problem) return problem;
  if (count > 40) return `This card has ${count} pieces; the limit is 40. Keep it glanceable.`;
  return null;
}

export function runCard(script: string, input: { data: unknown; me: string; size: "wide" | "small" }): Promise<CardRun> {
  const source = `
self.fetch = undefined; self.XMLHttpRequest = undefined; self.WebSocket = undefined; self.EventSource = undefined; self.importScripts = undefined;
${script}
;self.onmessage = function (e) {
  try {
    var mod = self.__euclidCard; var fn = mod && (mod.default || mod);
    if (typeof fn !== "function") throw new Error("src/card.tsx needs a default export: export default function card(...) { ... }");
    var input = e.data; input.now = new Date();
    self.postMessage({ ok: true, json: JSON.stringify(fn(input)) });
  } catch (err) { self.postMessage({ ok: false, error: String((err && err.message) || err) }); }
};`;
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(url);
    } catch (e) {
      URL.revokeObjectURL(url);
      return resolve({ ok: false, error: `Couldn't run the card here: ${(e as Error).message}` });
    }
    const finish = (r: CardRun) => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "The card took longer than a second. Cards must be quick: no loops over big data, no waiting." }), 1000);
    worker.onerror = (e) => {
      e.preventDefault();
      finish({ ok: false, error: e.message || "The card failed to load" });
    };
    worker.onmessage = (e: MessageEvent<{ ok: boolean; json?: string; error?: string }>) => {
      if (!e.data.ok) return finish({ ok: false, error: e.data.error ?? "The card failed" });
      let value: unknown;
      try {
        value = e.data.json === undefined ? undefined : JSON.parse(e.data.json);
      } catch {
        return finish({ ok: false, error: "The card returned something that isn't plain data" });
      }
      const plain = explain(value);
      if (plain) return finish({ ok: false, error: plain });
      const parsed = parseCard(value);
      finish(parsed.ok ? { ok: true, card: parsed.card } : { ok: false, error: parsed.error });
    };
    worker.postMessage(input);
  });
}

/** What a card gets when there's no data at all: null for id queries, [] for lists. Cards must handle this. */
export function emptyCardData(manifest: Pick<Manifest, "card"> | null | undefined) {
  return Object.fromEntries(Object.entries(manifest?.card?.data ?? {}).map(([name, q]) => [name, "id" in q ? null : []]));
}

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
