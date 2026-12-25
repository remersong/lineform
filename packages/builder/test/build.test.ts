import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateFilesJson } from "@euclid/contracts";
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
      [{ ...meds, "src/App.tsx": `import _ from "lodash";\nconsole.log(_);\n` + meds["src/App.tsx"] }, /"lodash" isn't available/],
      [{ ...meds, "src/App.tsx": `import { x } from "./nope";\nconsole.log(x);\n` + meds["src/App.tsx"] }, /Can't find "\.\/nope"/],
      [{ ...meds, "src/App.tsx": meds["src/App.tsx"] + "\nexport const = ;\n" }, /src\/App\.tsx:\d+:\d+: /],
      [{ ...meds, "euclid.json": '{"name":"Meds"}' }, /euclid\.json/],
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
    const style = html.indexOf("@layer euclid-base");
    expect(style).toBeGreaterThan(0);
    expect(style).toBeLessThan(html.indexOf('rel="stylesheet"'));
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
    expect(js).toContain('"../_runtime/1/euclid-sdk.js"');
    expect(js).not.toContain("react.production"); // React itself isn't bundled
    expect(shared.runtime).toBe("1");
    const size = (r: typeof shared) => Object.values(r.files).reduce((n, f) => n + f.byteLength, 0);
    expect(size(shared)).toBeLessThan(size(bundled) / 3);
  });
});

describe("cards (ADR-029)", () => {
  const card = `import { Card, Title, Caption, Dots, type CardInput, type Doc } from "@euclid/card";
import { format } from "date-fns";
export default function card({ data, now }: CardInput<{ today: Doc<{ takenAt: string }> | null }>) {
  return <Card><Title tone={data.today ? "good" : "warn"}>{data.today ? "Taken" : "Not yet"}</Title><Caption>{format(now, "EEEE")}</Caption><Dots values={[true, false]} /></Card>;
}`;
  const withCard = (src: string, manifest = true) => {
    const m = JSON.parse(meds["euclid.json"]!);
    if (manifest) m.card = { data: { today: { collection: Object.keys(m.collections)[0], id: "{date}" } } };
    return { ...meds, "euclid.json": JSON.stringify(m), "src/card.tsx": src };
  };

  it("builds src/card.tsx into card.js, which returns a valid card", async () => {
    const r = await build(native, snapshot, withCard(card));
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(r.filesJson.map((f) => f.path)).toContain("card.js");
    const { runInNewContext } = await import("node:vm");
    const sandbox: Record<string, any> = {};
    runInNewContext(text(r.files["card.js"]!), sandbox);
    const out = sandbox.__euclidCard.default({ data: { today: null }, now: new Date(2026, 11, 24), me: "x", size: "small" });
    const { parseCard } = await import("@euclid/contracts");
    expect(parseCard(out)).toMatchObject({ ok: true });
    expect(out.children[0]).toEqual({ type: "text", text: "Not yet", style: "title", tone: "warn" });
  });

  it("refuses anything that draws", async () => {
    const r = await build(native, snapshot, withCard(`import { useState } from "react";\nexport default () => useState;`));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/isn't available to cards/);
    const r2 = await build(native, snapshot, withCard(`export default () => <div />;`));
    expect(r2.ok).toBe(true); // builds; refused when it runs, with a clear message from the JSX runtime
  });

  it("needs src/card.tsx when euclid.json has a card section", async () => {
    const { "src/card.tsx": _, ...noCard } = withCard(card);
    const r = await build(native, snapshot, noCard);
    expect(r.ok).toBe(false);
  });
});
