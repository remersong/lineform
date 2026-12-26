import { describe, expect, it } from "vitest";
import { missingImports, parseAnswer, placeFile, placeLoose, sourceAdvice, type Manifest } from "../src";

const manifest = (extra: object = {}) => ({ name: "Turns", collections: { chores: { access: "shared" } }, ...extra }) as unknown as Manifest;
const main = 'import "@lineform/sdk";\n';

describe("sourceAdvice", () => {
  it("names a collection that isn't declared, once, with the line to add", () => {
    const src = 'const a = useQuery<{ n: string }>("done", {});\nlineform.data.insert("done", {});\nuseQuery("chores");\n';
    const out = sourceAdvice({ "src/main.tsx": main, "src/data.ts": src }, manifest());
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('src/data.ts:1: Collection "done" isn\'t in lineform.json');
    expect(out[0]).toContain('"done": { "access": "shared" }');
  });
  it("covers the server, including reads as a person", () => {
    const out = sourceAdvice({ "server/index.ts": 'await ctx.data.as(ctx.user.id).get("votes", id);\n' }, manifest());
    expect(out[0]).toContain('Collection "votes"');
  });
  it("ignores FormData, comments and variables", () => {
    const src = 'const data = new FormData(f);\ndata.get("name");\n// lineform.data.get("old", 1)\nuseQuery<Note>(space);\n';
    expect(sourceAdvice({ "src/main.tsx": main, "src/a.ts": src }, manifest())).toEqual([]);
  });
  it("names hosts to declare, and accepts declared ones, wildcards and services", () => {
    const m = manifest({ connects: ["api.example.com", "*.tile.org"], services: { films: { url: "https://films.example.org" } } });
    const src = 'fetch("https://api.example.com/x");\nfetch(`https://a.tile.org/1`);\nfetch("https://films.example.org/?i=1");\nfetch("https://other.net/y");\n';
    const out = sourceAdvice({ "src/main.tsx": main, "src/a.ts": src }, m);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('"connects": ["other.net"]');
  });
  it("notices a missing SDK import and a missing server", () => {
    const out = sourceAdvice({ "src/main.tsx": "export {};\n", "src/a.ts": 'lineform.server.fetch("/x");\n' }, manifest()).join("\n");
    expect(out).toContain('import "@lineform/sdk"');
    expect(out).toContain("server/index.ts");
  });
});

describe("parseAnswer", () => {
  it("reads fenced files and drops the talk around them", () => {
    const a = parseAnswer('Here you go!\n\nFILE: lineform.json\n```json\n{ "name": "Turns" }\n```\nEND FILE\n\n**FILE: src/App.tsx**\n```tsx\nexport const App = 1;\n```\nEND FILE\nEnjoy!');
    expect(a).toMatchObject({ files: { "lineform.json": '{ "name": "Turns" }\n', "src/App.tsx": "export const App = 1;\n" }, cutOff: null, refused: [] });
  });
  it("reads files whose fences were lost in copying", () => {
    expect(parseAnswer("FILE: src/a.ts\nexport const a = 1;\n\nexport const b = 2;\nEND FILE").files["src/a.ts"]).toBe("export const a = 1;\n\nexport const b = 2;\n");
  });
  it("never keeps a file the answer stopped inside", () => {
    const a = parseAnswer("FILE: src/a.ts\n```ts\nexport const a = 1;\n```\nEND FILE\nFILE: src/App.tsx\n```tsx\nexport function App() {");
    expect(Object.keys(a.files)).toEqual(["src/a.ts"]);
    expect(a.cutOff).toBe("src/App.tsx");
  });
  it("accepts a missing END FILE when the block is closed, and refuses paths outside the app", () => {
    const a = parseAnswer("FILE: src/a.ts\n```ts\nconst t = `x`;\n```\nFILE: package.json\n{}\nEND FILE\nFILE: src/b.ts\n```\n1\n```\n");
    expect(Object.keys(a.files)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(a.refused).toEqual(["package.json"]);
  });
  it("reads blocks named the chatbot's own way", () => {
    const a = parseAnswer('### `src/App.tsx`\n\n```tsx\nexport const App = 1;\n```\n\n```json lineform.json\n{}\n```\n\n```ts\n// src/data.ts\nexport {};\n```\nRun it with:\n```sh\nnpm start\n```\n');
    expect(Object.keys(a.files)).toEqual(["src/App.tsx", "lineform.json", "src/data.ts"]);
    expect(parseAnswer("Here is App.tsx:\n```tsx\nexport const App = () => {").cutOff).toBe("src/App.tsx");
  });
});

describe("placeFile", () => {
  it("puts files that lost their folders back", () => {
    expect(["App.tsx", "lineform.json", "data (1).ts", "index.css", "index.ts", "my-app/src/App.tsx", "./src/a.ts"].map((n) => placeFile(n))).toEqual(["src/App.tsx", "lineform.json", "src/data.ts", "src/index.css", "server/index.ts", "src/App.tsx", "src/a.ts"]);
    expect(placeFile("Store.tsx", ["src/screens/Store.tsx"])).toBe("src/screens/Store.tsx");
  });
});

describe("code that comes without a name", () => {
  const app = 'import { useState } from "react";\nimport { add, type Item } from "./data";\nimport { Row } from "./Row";\nexport function App() { return <Row />; }\n';
  const data = 'import { lineform } from "@lineform/sdk";\nexport type Item = { n: string };\nexport const add = (n: string) => lineform.data.insert("items", { n });\n';
  const row = "export function Row() { return <p>hi</p>; }\n";
  const json = '{ "name": "List", "collections": {} }\n';

  it("is recognized in any order, pasted one at a time", () => {
    for (const order of [[json, app, data, row], [row, data, json, app], [data, app, row, json]]) {
      let files: Record<string, string> = { "src/main.tsx": 'import { App } from "./App";\n' };
      let loose: string[] = [];
      for (const piece of order) {
        const a = parseAnswer(piece);
        expect(a.loose).toHaveLength(1);
        ({ files, loose } = placeLoose([...loose, ...a.loose], { ...files, ...a.files }));
      }
      expect(loose).toEqual([]);
      expect(files).toMatchObject({ "lineform.json": json, "src/App.tsx": app, "src/data.ts": data, "src/Row.tsx": row });
      expect(missingImports(files)).toEqual([]);
    }
  });
  it("says what's still needed", () => {
    expect(missingImports({ "src/App.tsx": app }).map((m) => m.path)).toEqual(["src/data.ts", "src/Row.tsx"]);
  });
  it("reads several unnamed blocks, and one block with every file", () => {
    expect(parseAnswer(`First:\n\`\`\`json\n${json}\`\`\`\nThen:\n\`\`\`tsx\n${app}\`\`\`\nRun:\n\`\`\`sh\nnpm start\n\`\`\``).loose).toHaveLength(2);
    const one = `FILE: lineform.json\n${json}END FILE\n\nFILE: src/App.tsx\n${app}END FILE\n`;
    for (const t of [one, "Here you go:\n```\n" + one + "```\nEnjoy!"]) expect(parseAnswer(t).files).toEqual({ "lineform.json": json, "src/App.tsx": app });
    expect(parseAnswer("Sure, here is your app! I will import some things.").loose).toEqual([]);
  });
});
