// Bundles the type definitions the web code editor needs for autocomplete (the SDK, its bridge types, the UI kit, card pieces, the server kit, React) into
// public/editor/types.json, keyed by the virtual node_modules path Monaco's TypeScript worker resolves imports to.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const repo = path.resolve(import.meta.dirname, "../../..");
const tsc = path.join(path.dirname(require.resolve("typescript/package.json")), "bin/tsc");
const tmp = mkdtempSync(path.join(tmpdir(), "lineform-editor-types-"));
const types = {};

function emit(pkg, entries) {
  const out = path.join(tmp, pkg);
  const src = path.join(repo, "packages", pkg, "src");
  execFileSync(
    process.execPath,
    [tsc, ...entries.map((e) => path.join(src, e)), "--ignoreConfig", "--declaration", "--emitDeclarationOnly", "--skipLibCheck", "--strict",
      "--jsx", "react-jsx", "--module", "esnext", "--moduleResolution", "bundler", "--target", "es2022", "--lib", "es2022,dom",
      "--rootDir", src, "--outDir", out],
    { cwd: path.join(repo, "packages", pkg), stdio: "inherit" },
  );
  for (const f of readdirSync(out)) types[`file:///node_modules/@lineform/${pkg}/${f}`] = readFileSync(path.join(out, f), "utf8");
}

emit("bridge", ["index.ts"]);
emit("sdk", ["index.ts", "react.ts"]);
emit("ui", ["index.ts"]);
emit("card", ["index.ts"]);
emit("server", ["index.ts"]);

const copy = (pkgJson, files, as) => {
  const dir = path.dirname(require.resolve(pkgJson));
  for (const f of files) types[`file:///node_modules/${as}/${f}`] = readFileSync(path.join(dir, f), "utf8");
};
copy("@types/react/package.json", ["index.d.ts", "global.d.ts", "jsx-runtime.d.ts", "jsx-dev-runtime.d.ts"], "@types/react");
copy("@types/react-dom/package.json", ["index.d.ts", "client.d.ts"], "@types/react-dom");
const reactTypesDir = path.dirname(require.resolve("@types/react/package.json"));
copy(createRequire(path.join(reactTypesDir, "index.d.ts")).resolve("csstype/package.json"), ["index.d.ts"], "csstype");

// lucide-react's own definitions are 2.6 MB of icon previews. Apps need the names: a made-up icon is a common mistake.
const icons = Object.keys(createRequire(path.join(repo, "packages/builder/package.json"))("lucide-react")).filter((k) => /^[A-Z]/.test(k));
types["file:///node_modules/lucide-react/index.d.ts"] = `import type { ComponentType, ForwardRefExoticComponent, RefAttributes, SVGProps } from "react";
export type LucideProps = Omit<SVGProps<SVGSVGElement>, "ref"> & RefAttributes<SVGSVGElement> & { size?: string | number; absoluteStrokeWidth?: boolean };
export type LucideIcon = ForwardRefExoticComponent<LucideProps>;
export type IconNode = [string, Record<string, string>][];
export declare const icons: Record<string, LucideIcon>;
export declare function useLucideContext(): any;
export declare function createLucideIcon(name: string, node: IconNode): LucideIcon;
${icons.map((k) => `export declare const ${k}: ${/Provider|Context|^Icon$/.test(k) ? "ComponentType<any>" : "LucideIcon"};`).join("\n")}
`;

rmSync(tmp, { recursive: true, force: true });
// Output folder: the web shell's public/editor by default; the desktop app passes its own.
const out = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(import.meta.dirname, "../public/editor");
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "types.json"), JSON.stringify(types));
console.log(`editor types: ${Object.keys(types).length} files`);
