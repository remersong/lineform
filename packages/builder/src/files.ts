// Files and background workers that travel next to an app's code (ADR-051): a library's .wasm, a model, a worker. They're saved in assets/ and
// asked for by address, so the app starts without them. Written the way Vite and webpack do it, so libraries and people's habits work:
//   new Worker(new URL("./count.ts", import.meta.url), { type: "module" })     an app's or a library's own worker, bundled
//   new URL("./engine.wasm", import.meta.url)                                  inside a library
//   import engine from "some-lib/engine.wasm?url"                              any file of a library, as an address
import { contentTypeFor, sha256Hex } from "@lineform/contracts";

/** The module that gives addresses, brought in by whatever needs one. */
export const FILES_MODULE = "lineform:files";
/**
 * `__lineformFile` gives a file's address: next to the code, or a blob in previews that are one page (previewDocument in shell-kit sets
 * `__lineformFiles`). Browsers refuse a worker from another origin, which on the web is every app's own files (its frame has no origin), so
 * `Worker` starts a small one of the page's own that loads the real one.
 *
 * Workers built here (".worker.js") are plain scripts, even if the code says "module": Chrome (159) can't start a module from a blob in a frame
 * without an origin. A library's ready-made module starts from a data: address there. In a one-page preview that isn't possible, and libraries
 * like pdfjs-dist then do the work without a worker.
 */
export const FILES_CODE = `const g = globalThis;
g.__lineformFile ??= (name, base) => g.__lineformFiles?.[name] ?? new URL(name, base).href;
if (g.Worker && !g.Worker.__lineform) {
  const Native = g.Worker;
  g.Worker = class Worker extends Native {
    static __lineform = true;
    constructor(url, options) {
      let at = String(url);
      let made;
      if (/\\.worker\\.js(#|$)/.test(at)) options = { ...options, type: "classic" };
      if (!/^(blob|data):/.test(at)) {
        at = JSON.stringify(new URL(at, g.document?.baseURI ?? g.__lineformBase ?? g.location.href).href);
        const start = options?.type === "module" ? "import " + at + ";" : "self.__lineformBase=" + at + ";importScripts(" + at + ");";
        if (options?.type === "module" && g.origin === "null") at = "data:text/javascript," + encodeURIComponent(start);
        else made = at = URL.createObjectURL(new Blob([start], { type: "text/javascript" }));
      }
      super(at, options);
      if (made) setTimeout(() => URL.revokeObjectURL(made), 60000);
    }
  };
}
`;

type Found = { namespace: "app" | "npm"; path: string };
type Job = { name: string } & ({ bytes: Uint8Array; from: string } | { worker: Found });
export type Files = ReturnType<typeof makeFiles>;

const COMMENTS = String.raw`(?:\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/\s*)*`;
const NEW_URL = new RegExp(String.raw`(\bnew\s+(?:Shared)?Worker\s*\(\s*${COMMENTS})?\bnew\s+URL\(\s*${COMMENTS}(["'\`])([^"'\`$\n]+)\2\s*,\s*import\.meta\.url\s*,?\s*\)`, "g");
const CODE = /\.([cm]?[jt]s|[jt]sx)$/;

/** What one build found that has to go next to the code. Only what the finished code still mentions is kept. */
export function makeFiles() {
  const jobs = new Map<string, Job>();
  const decoder = new TextDecoder();
  const nameFor = async (path: string, about: Uint8Array, extension: string) => {
    const base = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]*$/, "").replace(/[^\w-]+/g, "-").slice(0, 40);
    return `${base}-${(await sha256Hex(about)).slice(0, 8)}.${extension}`;
  };

  /** A file as it is. Kinds browsers have no type for are served as plain bytes; so are pages, which mustn't open on their own. */
  async function file(path: string, bytes: Uint8Array) {
    const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase().replace(/^[cm]js$/, "js");
    const name = await nameFor(path, bytes, extension !== "html" && contentTypeFor(`x.${extension}`) ? extension : "bin");
    jobs.set(name, { name, bytes, from: path });
    return name;
  }
  /** Named after where it is, not what's in it, so a worker can start more of itself. */
  async function worker(found: Found) {
    const name = await nameFor(found.path, new TextEncoder().encode(`${found.namespace}:${found.path}`), "worker.js");
    jobs.set(name, { name, worker: found });
    return name;
  }

  return {
    jobs,
    file,
    /** The module `import x from "lib/file.wasm"` gives: its address. */
    async address(path: string, bytes: Uint8Array) {
      return `import "${FILES_MODULE}";\nexport default __lineformFile("${await file(path, bytes)}", import.meta.url);`;
    },
    /** Points every `new URL("./x", import.meta.url)` at the saved file. `find` answers null for what isn't there. */
    async rewrite(code: string, find: (specifier: string) => (Found & { bytes: Uint8Array }) | null) {
      if (!code.includes("import.meta.url")) return { code, missing: [] as { specifier: string; index: number }[] };
      const missing: { specifier: string; index: number }[] = [];
      let out = "";
      let last = 0;
      for (const m of code.matchAll(NEW_URL)) {
        const [whole, before = "", , specifier] = m;
        if (/^([a-z][a-z\d+.-]*:|\/\/)/i.test(specifier!)) continue; // an address already
        const hit = find(specifier!.replace(/[?#].*$/, ""));
        if (!hit) {
          missing.push({ specifier: specifier!, index: m.index });
          continue;
        }
        // Code with imports in it has to be bundled to run, and an app's own code to be JavaScript at all.
        const runs = CODE.test(hit.path) && (!!before || hit.namespace === "app" || /^\s*(import|export)\b/m.test(decoder.decode(hit.bytes)));
        const name = runs ? await worker(hit) : await file(hit.path, hit.bytes);
        out += `${code.slice(last, m.index)}${before}new URL(__lineformFile("${name}", import.meta.url))`;
        last = m.index + whole.length;
      }
      return { code: last ? `import "${FILES_MODULE}";${out}${code.slice(last)}` : code, missing };
    },
  };
}
