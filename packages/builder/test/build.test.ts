import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateFilesJson } from "@lineform/contracts";
import * as native from "esbuild";
import * as wasm from "esbuild-wasm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Snapshot } from "../src";

const here = path.dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(readFileSync(path.join(here, "../dist/snapshot.json"), "utf8")) as Snapshot;

function readDir(dir: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) Object.assign(out, readDir(full, `${prefix}${name}/`));
    else out[`${prefix}${name}`] = readFileSync(full, "utf8");
  }
  return out;
}
const meds = readDir(path.join(here, "fixtures/meds"));
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe("the guide's examples (templates/examples)", () => {
  const templates = path.join(here, "../../../templates");
  const base = readDir(path.join(templates, "react/src"), "src/");
  it.each(["turns", "reading", "lunch"])("%s builds with nothing to fix", async (name) => {
    const dir = path.join(templates, "examples", name);
    const files = { "index.html": readFileSync(path.join(templates, "react/index.html"), "utf8"), "src/main.tsx": base["src/main.tsx"]!, "src/index.css": base["src/index.css"]!, ...readDir(dir) };
    const r = await build(native, snapshot, files);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(r.warnings).toEqual([]);
  });
});

describe("build (native esbuild)", () => {
  it("builds an app that uses the SDK, Tailwind and allowlisted packages", async () => {
    const r = await build(native, snapshot, meds);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(validateFilesJson(r.filesJson)).toEqual([]);
    expect(r.manifest.name).toBe("Meds");
    const html = text(r.files["index.html"]!);
    expect(html).toMatch(/<script type="module" src="assets\/main-[A-Z0-9]+\.js"><\/script>/);
    expect(html).not.toMatch(/src\/main\.tsx/);
    const css = text(r.files[r.filesJson.find((f) => f.path.endsWith(".css"))!.path]!);
    expect(css).toContain("--color-brand");
    expect(css).toMatch(/\.bg-brand/);
    const js = text(r.files[r.filesJson.find((f) => f.path.endsWith(".js"))!.path]!);
    expect(js).toContain("token.refresh"); // the SDK is bundled
  });

  it("keeps fonts inlined in the CSS", async () => {
    const font = "data:font/woff2;base64,d09GMgABAAAA";
    const r = await build(native, snapshot, { ...meds, "src/index.css": `${meds["src/index.css"]}\n@font-face { font-family: "Own"; src: url(${font}) format("woff2"); }` });
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(text(r.files[r.filesJson.find((f) => f.path.endsWith(".css"))!.path]!)).toContain(font);
  });

  it("tree-shakes: one React copy, two lucide icons, small bundle", async () => {
    const r = await build(native, snapshot, meds);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const js = text(r.files[r.filesJson.find((f) => f.path.endsWith(".js"))!.path]!);
    expect(js.length).toBeLessThan(350 * 1024);
    expect(js).not.toContain("air-vent");
    // React's core exists once (a second copy, e.g. from the SDK resolving its own React, would break hooks).
    expect(js.match(/takes an object of state variables to update/g)?.length).toBe(1);
  });

  it("is deterministic", async () => {
    const a = await build(native, snapshot, meds);
    const b = await build(native, snapshot, meds);
    expect(a.ok && b.ok && a.filesJson).toEqual(b.ok && b.filesJson);
  });

  it("fails with actionable messages", async () => {
    const cases: [Record<string, string>, RegExp][] = [
      [{ ...meds, "src/App.tsx": `import fs from "node:fs";\nconsole.log(fs);\n` + meds["src/App.tsx"] }, /src\/App\.tsx:1:15: "node:fs" is part of Node/],
      [{ ...meds, "src/App.tsx": `import { renderToString } from "react-dom/server";\nconsole.log(renderToString);\n` + meds["src/App.tsx"] }, /"react-dom\/server" isn't part of Lineform/],
      [{ ...meds, "src/App.tsx": `import x from "@/components/x";\nconsole.log(x);\n` + meds["src/App.tsx"] }, /isn't a file or an npm package/],
      [{ ...meds, "src/App.tsx": `import { x } from "./nope";\nconsole.log(x);\n` + meds["src/App.tsx"] }, /Can't find "\.\/nope"/],
      [{ ...meds, "src/App.tsx": `import { Bread } from "lucide-react";\nconsole.log(Bread);\n` + meds["src/App.tsx"] }, /^src\/App\.tsx:1:\d+: lucide-react has no icon called "Bread"/m],
      [{ ...meds, "src/App.tsx": meds["src/App.tsx"] + "\nexport const = ;\n" }, /src\/App\.tsx:\d+:\d+: /],
      [{ ...meds, "lineform.json": '{"name":"Meds"}' }, /lineform\.json/],
      [{ ...meds, "../escape.ts": "" }, /Invalid path/],
    ];
    for (const [files, pattern] of cases) {
      const r = await build(native, snapshot, files);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.join("\n")).toMatch(pattern);
    }
  });
});

describe("build (esbuild-wasm)", () => {
  beforeAll(async () => {
    await wasm.initialize({});
  });
  afterAll(() => wasm.stop());

  it("produces byte-identical output to native esbuild", async () => {
    const [n, w] = await Promise.all([build(native, snapshot, meds), build(wasm, snapshot, meds)]);
    if (!n.ok || !w.ok) throw new Error("build failed");
    expect(w.filesJson).toEqual(n.filesJson);
  });
});

describe("native feel (ADR-026)", () => {
  it("injects the base styles first and sets the viewport", async () => {
    const r = await build(native, snapshot, meds);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const html = text(r.files["index.html"]!);
    expect(html).toContain('content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"');
    expect(html.match(/name="viewport"/g)).toHaveLength(1);
    const style = html.indexOf("@layer lineform-base");
    expect(style).toBeGreaterThan(0);
    expect(style).toBeLessThan(html.indexOf('rel="stylesheet"'));
  });

  it("warns when only the server can write a collection and there's no server", async () => {
    const json = JSON.parse(meds["lineform.json"]!);
    const files = { ...meds, "lineform.json": JSON.stringify({ ...json, collections: { ...json.collections, scores: { access: "shared", write: "server" } } }) };
    const r = await build(native, snapshot, files);
    expect(r.warnings.join("\n")).toMatch(/only the app's server can write "scores"/);
    const withServer = await build(native, snapshot, { ...files, "server/index.ts": 'import type { Server } from "@lineform/server";\nexport default {} satisfies Server;' });
    expect(withServer.warnings.join("\n")).not.toMatch(/scores/);
  });

  it("warns about webby patterns with file and line, ignoring comments", async () => {
    const files: Record<string, string> = {
      ...meds,
      "src/Bad.tsx": [
        "// alert('in a comment is fine')",
        "export function Bad() {",
        "  if (confirm('Delete?')) localStorage.setItem('x', '1');",
        "  navigator.vibrate(10);",
        '  return <a href="https://x.com" target="_blank" className="hover:underline">x</a>;',
        "}",
      ].join("\n"),
    };
    files["src/main.tsx"] += '\nimport { Bad } from "./Bad";\nconsole.log(Bad);';
    const r = await build(native, snapshot, files);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const w = r.warnings.join("\n");
    expect(w).toMatch(/src\/Bad\.tsx:3: confirm\(\) is blocked/);
    expect(w).toMatch(/src\/Bad\.tsx:3: localStorage doesn't sync/);
    expect(w).toMatch(/src\/Bad\.tsx:4: navigator\.vibrate/);
    expect(w).toMatch(/src\/Bad\.tsx:5: Links that open other pages/);
    expect(w).not.toMatch(/:1: alert/);
  });
});

describe("shared runtime (ADR-028)", () => {
  it("leaves React, the SDK and the kit to the runtime, for the app and its libraries", async () => {
    const bundled = await build(native, snapshot, meds);
    const shared = await build(native, snapshot, meds, { runtime: true });
    if (!bundled.ok || !shared.ok) throw new Error("build failed");
    const js = text(Object.entries(shared.files).find(([p]) => p.endsWith(".js"))![1]);
    expect(js).toContain('"../_runtime/1/react-jsx-runtime.js"');
    expect(js).toContain('"../_runtime/1/lineform-sdk.js"');
    expect(js).not.toContain("react.production"); // React itself isn't bundled
    expect(shared.runtime).toBe("1");
    const size = (r: typeof shared) => Object.values(r.files).reduce((n, f) => n + f.byteLength, 0);
    expect(size(shared)).toBeLessThan(size(bundled) / 3);
  });
});

describe("cards (ADR-029)", () => {
  const card = `import type { CardProps, Doc } from "@lineform/card";
import { Pill } from "lucide-react";
import { format } from "date-fns";
export default function Card({ data, now }: CardProps<{ today: Doc<{ takenAt: string }> | null }>) {
  return <div className="grid h-full place-items-center bg-brand text-white"><Pill />{data.today ? "Taken" : "Not yet"} {format(now, "EEEE")}</div>;
}`;
  const withCard = (src: string, extra: Record<string, unknown> = {}) => {
    const m = JSON.parse(meds["lineform.json"]!);
    m.card = { data: { today: { collection: Object.keys(m.collections)[0], id: "{date}" } } };
    Object.assign(m, extra);
    return { ...meds, "lineform.json": JSON.stringify(m), "src/card.tsx": src };
  };

  it("builds src/card.tsx into one self-contained card.html with the app's theme", async () => {
    const r = await build(native, snapshot, withCard(card, { connects: ["tile.openstreetmap.org"] }));
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(r.filesJson.map((f) => f.path)).toContain("card.html");
    const html = text(r.files["card.html"]!);
    expect(html).toContain("connect-src 'none'"); // a card can't call anything
    expect(html).toContain("img-src data: blob: https://tile.openstreetmap.org");
    expect(html).toMatch(/\.bg-brand/); // Tailwind with the app's own theme
    expect(html).toContain("__lineformCardInput");
    expect(html).not.toMatch(/<script[^>]+src=/); // everything inline
  });

  it("refuses the SDK (cards get their data passed in)", async () => {
    const r = await build(native, snapshot, withCard(`import { lineform } from "@lineform/sdk";\nexport default () => <div>{String(lineform)}</div>;`));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/isn't available to cards/);
  });

  it("needs src/card.tsx when lineform.json has a card section", async () => {
    const { "src/card.tsx": _, ...noCard } = withCard(card);
    const r = await build(native, snapshot, noCard);
    expect(r.ok).toBe(false);
  });
});

describe("server (ADR-031)", () => {
  const server = `import { route, type Server } from "@lineform/server";
import { formatISO } from "date-fns";
export default {
  requests: route({ "GET /hello/:name": (req, ctx) => Response.json({ hi: ctx.params.name, at: formatISO(0) }) }),
} satisfies Server;
`;

  it("builds server/index.ts into server/index.js, wrapped by serve()", async () => {
    const r = await build(native, snapshot, { ...meds, "server/index.ts": server });
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(validateFilesJson(r.filesJson)).toEqual([]);
    const js = text(r.files["server/index.js"]!);
    expect(js).toContain("x-lineform-kind");
    expect(js).toMatch(/export\s*\{/);
    // The app's own bundle doesn't include the server.
    const appJs = text(r.files[r.filesJson.find((f) => f.path.startsWith("assets/") && f.path.endsWith(".js"))!.path]!);
    expect(appJs).not.toContain("x-lineform-kind");
  });

  it("refuses browser-only imports in the server", async () => {
    const r = await build(native, snapshot, { ...meds, "server/index.ts": `import { lineform } from "@lineform/sdk";\nexport default { requests: () => new Response(String(lineform)) };` });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/isn't available to an app's server/);
  });

  it("leaves apps without a server alone", async () => {
    const r = await build(native, snapshot, meds);
    expect(r.ok && r.files["server/index.js"]).toBeFalsy();
  });
});
