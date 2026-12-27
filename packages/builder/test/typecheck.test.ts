import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { typecheck } from "../src/typecheck";

const lib = path.dirname(createRequire(import.meta.url).resolve("typescript-js"));
const libs = Object.fromEntries(readdirSync(lib).filter((f) => /^lib\..*\.d\.ts$/.test(f)).map((f) => [f, readFileSync(path.join(lib, f), "utf8")]));
const types = { "file:///node_modules/@lineform/ui/index.d.ts": "export declare function pick<T extends string>(o: { value: T; onChange: (v: T) => void }): void;" };
const check = (code: string) => typecheck({ "src/a.ts": code }, types, libs);

describe("typecheck", () => {
  it("finds what would break when it runs", () => {
    expect(check("export const go = () => setEditing(null);")).toEqual([expect.stringContaining("src/a.ts:1:25: Cannot find name 'setEditing'")]);
    expect(check('import { pick } from "@lineform/ui";\npick({ value: "a", onChange() {}, wobble: 1 });')[0]).toContain("wobble");
    expect(check('import { nope } from "@lineform/ui";\nnope();')[0]).toContain("nope");
  });
  it("accepts npm packages it has no types for, used as values, types and generics", () => {
    expect(check('import L, { type LatLng } from "leaflet";\nimport { create, type Store } from "zustand";\nlet m: L.Map; let p: LatLng;\nexport const s: Store<{ a: 1 }> = create<{ a: 1 }>()((set) => ({ a: 1 }));\nm.fly(p.lat);')).toEqual([]);
  });
  it("lets loose but working code through", () => {
    expect(check('import { icons } from "recharts";\nimport { pick } from "@lineform/ui";\nlet v: "a" | "b" = "a";\nconst set = (x: "a" | "b") => { v = x; };\npick({ value: v, onChange: set });\nexport function f(x) { try { return icons[x].y ?? document.title.at(-1); } catch (e) { return e.message; } }')).toEqual([]);
  });
});
