// Finds mistakes that build fine but break when the app runs: a name that doesn't exist, a kit component given a prop it doesn't have.
// Packed with the TypeScript compiler into one file (scripts/make-typecheck.mjs) that the helper and the web shell load when needed.
// Loose on purpose: it's for code that would misbehave, not for style.
import ts from "typescript-js";

/**
 * What TypeScript says about correct code when a package has no types: "Untyped function calls may not accept type arguments", "Namespace has
 * no exported member" and "Cannot use namespace as a type".
 */
const NO_TYPES = new Set([2347, 2694, 2709]);
const MAX = 25;

/** `types`: types.json (apps/web/scripts/make-editor-types.mjs), and those of the app's npm packages (packageTypes). `libs`: TypeScript's own lib.*.d.ts, by file name. */
export function typecheck(source: Record<string, string>, types: Record<string, string>, libs: Record<string, string>): string[] {
  const files = new Map<string, string>();
  for (const [uri, text] of Object.entries(types)) files.set(uri.replace(/^file:\/\//, ""), text);
  for (const [name, text] of Object.entries(libs)) files.set(`/lib/${name}`, text);
  for (const [p, text] of Object.entries(source)) if (/\.(tsx?|jsx?|json)$/.test(p)) files.set(`/app/${p}`, text);
  // Anything without types here (npm packages, CSS) is accepted: whatever is imported from it can be used in any way.
  files.set("/app/untyped.d.ts", 'declare module "*";');

  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: [],
    strict: true,
    noImplicitAny: false,
    strictNullChecks: false,
    useUnknownInCatchVariables: false,
    strictPropertyInitialization: false,
    allowJs: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    noEmit: true,
    paths: { "*": ["/node_modules/*", "/node_modules/@types/*"] },
  };
  const dirs = new Set<string>();
  for (const f of files.keys()) for (let d = f; (d = d.slice(0, d.lastIndexOf("/"))); ) dirs.add(d);
  const host: ts.CompilerHost = {
    fileExists: (f) => files.has(f),
    readFile: (f) => files.get(f),
    directoryExists: (d) => dirs.has(d.replace(/\/$/, "")),
    getSourceFile: (f, version) => (files.has(f) ? ts.createSourceFile(f, files.get(f)!, version, true) : undefined),
    getDefaultLibFileName: () => "/lib/lib.es2023.d.ts",
    getDefaultLibLocation: () => "/lib",
    writeFile: () => {},
    getCurrentDirectory: () => "/app",
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  const roots = [...files.keys()].filter((f) => f.startsWith("/app/") && /\.(tsx?|jsx?)$/.test(f));
  const program = ts.createProgram(roots, options, host);
  const out: string[] = [];
  for (const root of roots) {
    const file = program.getSourceFile(root);
    if (!file) continue;
    for (const d of program.getSemanticDiagnostics(file)) {
      if (d.category !== ts.DiagnosticCategory.Error || d.start === undefined || NO_TYPES.has(d.code)) continue;
      const at = file.getLineAndCharacterOfPosition(d.start);
      out.push(`${root.slice(5)}:${at.line + 1}:${at.character + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, " ").replace(/\s+/g, " ").slice(0, 300)}`);
    }
  }
  return out.length > MAX ? [...out.slice(0, MAX), `…and ${out.length - MAX} more like these`] : out;
}
