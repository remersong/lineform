// Live preview in the browser: a fresh build packed into one self-contained page (CSS and JS inlined) for a sandboxed
// srcdoc iframe, so nothing is uploaded on each change. The page carries the app CSP as a meta tag; inline script is
// allowed only because the page *is* the build (there's no other script to inject into it).
import { appCsp, contentTypeFor, GUARD, withGuard } from "@lineform/contracts";

const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export function previewDocument(files: Record<string, Uint8Array>, apiUrl: string, connects: readonly string[] = []) {
  let html = textOf(files["index.html"]!);
  const csp = appCsp(apiUrl, connects, "inline");
  const rest = new Set(Object.keys(files).filter((p) => p.startsWith("assets/")));
  html = html.replace(/<link rel="stylesheet" href="(assets\/[^"]+\.css)">/g, (_m, path: string) =>
    files[path] && rest.delete(path) ? `<style>${textOf(files[path]).replace(/<\/style/gi, "<\\/style")}</style>` : "",
  );
  html = html.replace(/<script type="module" src="(assets\/[^"]+\.js)"><\/script>/g, (_m, path: string) =>
    files[path] && rest.delete(path) ? `<script type="module">${textOf(files[path]).replace(/<\/script/gi, "<\\/script")}</script>` : "",
  );
  html = html.replace(/<head>/i, () => `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}">${rest.size ? `\n    ${besideScript(files, [...rest])}` : ""}`);
  return withGuard(html, `<script>${GUARD}</script>`); // as in a saved version
}

/**
 * The files next to the code (ADR-051: workers, a library's .wasm), as blobs the page makes for itself. The code asks for them through
 * `__lineformFile` (packages/builder/src/files.ts). Workers come last and are told the others' addresses, since they don't see the page's.
 * Each address ends in the file's name: some libraries go by the ending.
 */
function besideScript(files: Record<string, Uint8Array>, paths: string[]) {
  const list = paths.sort((a, b) => Number(a.endsWith(".js")) - Number(b.endsWith(".js"))).map((p) => [p.slice("assets/".length), contentTypeFor(p) ?? "application/octet-stream", base64(files[p]!)]);
  return `<script>(()=>{const f=globalThis.__lineformFiles={};for(const[n,t,b]of ${JSON.stringify(list)}){const d=Uint8Array.from(atob(b),c=>c.charCodeAt(0));f[n]=URL.createObjectURL(new Blob(n.endsWith(".js")?["self.__lineformFiles="+JSON.stringify(f)+";",d]:[d],{type:t}))+"#"+n}})()</script>`;
}

function base64(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
