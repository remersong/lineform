// Live preview in the browser: a fresh build packed into one self-contained page (CSS and JS inlined) for a sandboxed
// srcdoc iframe, so nothing is uploaded on each change. The page carries the app CSP as a meta tag; inline script is
// allowed only because the page *is* the build (there's no other script to inject into it).

const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export function previewDocument(files: Record<string, Uint8Array>, apiUrl: string) {
  let html = textOf(files["index.html"]!);
  const csp = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    `connect-src ${apiUrl}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  html = html.replace(/<head>/i, `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`);
  html = html.replace(/<link rel="stylesheet" href="(assets\/[^"]+\.css)">/g, (_m, path: string) =>
    files[path] ? `<style>${textOf(files[path]).replace(/<\/style/gi, "<\\/style")}</style>` : "",
  );
  html = html.replace(/<script type="module" src="(assets\/[^"]+\.js)"><\/script>/g, (_m, path: string) =>
    files[path] ? `<script type="module">${textOf(files[path]).replace(/<\/script/gi, "<\\/script")}</script>` : "",
  );
  return html;
}
