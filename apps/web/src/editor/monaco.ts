// Monaco (VS Code's editor) for the web code editor. Loaded only on the editor page.
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import CssWorker from "monaco-editor/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "typescript" || label === "javascript") return new TsWorker();
    if (label === "css") return new CssWorker();
    if (label === "json") return new JsonWorker();
    if (label === "html") return new HtmlWorker();
    return new EditorWorker();
  },
};

const ts = monaco.typescript;
ts.typescriptDefaults.setCompilerOptions({
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.NodeJs,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  esModuleInterop: true,
  skipLibCheck: true,
  allowNonTsExtensions: true,
  isolatedModules: true,
  lib: ["es2022", "dom", "dom.iterable"],
});
// Types come with the SDK, the kit and React, and are fetched for npm packages. Anything else resolves to `any` rather than an error.
// 2307: cannot find module (also covers `import "./index.css"`).
ts.typescriptDefaults.setDiagnosticsOptions({ diagnosticCodesToIgnore: [2307] });
ts.typescriptDefaults.setEagerModelSync(true);

let libs: Record<string, string> = {};
let packageLibs: Record<string, string> = {};
const setLibs = () => ts.typescriptDefaults.setExtraLibs(Object.entries({ ...packageLibs, ...libs }).map(([filePath, content]) => ({ filePath, content })));

/** The types of the app's npm packages (ADR-042). */
export function setPackageTypes(types: Record<string, string>) {
  packageLibs = types;
  setLibs();
}

let typesLoaded: Promise<void> | null = null;
export function loadTypes() {
  typesLoaded ??= fetch("/editor/types.json")
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : ({} as Record<string, string>)))
    .then((own) => {
      libs = own;
      setLibs();
    })
    .catch(() => {});
  return typesLoaded;
}

export const uriFor = (path: string) => monaco.Uri.parse(`file:///${path}`);

export function languageFor(path: string) {
  if (/\.tsx?$/.test(path)) return "typescript";
  if (/\.jsx?$/.test(path)) return "javascript";
  if (path.endsWith(".css")) return "css";
  if (path.endsWith(".json")) return "json";
  if (path.endsWith(".html")) return "html";
  return "plaintext";
}

export const themeFor = (dark: boolean) => (dark ? "vs-dark" : "vs");

export { monaco };
