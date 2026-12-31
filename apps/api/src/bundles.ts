import { appCsp, contentTypeFor, GUARD, withGuard, type Manifest } from "@lineform/contracts";
import { Hono } from "hono";
import type { AppEnv } from "./env";
import { forbidden, notFound } from "./errors";

// Signed bundle URLs: /b/<exp>.<accountId>.<mac>/<deploymentId>/<path>. The signature is a path segment so relative
// asset URLs inherit it. Valid for an hour; launch issues a fresh one each time.
export const BUNDLE_URL_TTL_SECONDS = 60 * 60;

const encoder = new TextEncoder();

function b64url(bytes: ArrayBuffer) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(text: string) {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// Separate the bundle-URL key from the app-token key even though both derive from one secret.
const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(`bundle-url:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function signBundleSegment(secret: string, deploymentId: string, accountId: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + BUNDLE_URL_TTL_SECONDS;
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(`${deploymentId}.${accountId}.${exp}`));
  return `${exp}.${accountId}.${b64url(mac)}`;
}

async function verifyBundleSegment(secret: string, segment: string, deploymentId: string) {
  const [expText, accountId, mac] = segment.split(".");
  const exp = Number(expText);
  if (!accountId || !mac || !Number.isInteger(exp) || exp < Date.now() / 1000) return false;
  try {
    return await crypto.subtle.verify("HMAC", await hmacKey(secret), b64urlDecode(mac), encoder.encode(`${deploymentId}.${accountId}.${exp}`));
  } catch {
    return false;
  }
}

/** Where a version's files are kept: under its own ID, except that copies share one set, named at the end of the ID: a demo app's (ADR-050), or the version someone's own copy came from (ADR-053). */
export const storedAs = (deploymentId: string) => /-(starter-[0-9a-f]{16})$/.exec(deploymentId)?.[1] ?? /-from-([0-9a-f-]{36})$/.exec(deploymentId)?.[1] ?? deploymentId;
export const bundleKey = (deploymentId: string, path: string) => `bundle:${storedAs(deploymentId)}:${path}`;

const GUARD_PATH = "_guard.js";

export const bundleRoutes = new Hono<AppEnv>();

bundleRoutes.get("/:sig/:deploymentId/*", async (c) => {
  const { sig, deploymentId } = c.req.param();
  if (!(await verifyBundleSegment(c.env.APP_TOKEN_SECRET, sig, deploymentId))) throw forbidden("Link expired or invalid");

  const prefix = `/b/${sig}/${deploymentId}/`;
  let path = decodeURIComponent(c.req.path.slice(prefix.length)) || "index.html";

  // The shared runtime (ADR-028): the same files for every app, from the web shell's static assets. Apps import it
  // relatively (../_runtime/…), so it's served next to their own files, under the same signed URL.
  const runtime = path.match(/^_runtime\/(\d+)\/([\w./-]+\.js)$/);
  if (runtime && !path.includes("..")) {
    const res = await c.env.ASSETS.fetch(new Request(new URL(`/_runtime/${runtime[1]}/${runtime[2]}`, c.req.url)));
    if (!res.ok) throw notFound();
    return new Response(res.body, {
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
        // Minor runtime releases replace these files in place, which is how fixes reach every app.
        "Cache-Control": "public, max-age=3600",
      },
    });
  }
  // What runs first in every app's page (withGuard).
  if (path === GUARD_PATH) return new Response(GUARD, { headers: { "Content-Type": "text/javascript; charset=utf-8", "X-Content-Type-Options": "nosniff", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
  // The app's backend (ADR-031) is stored with the bundle but only ever runs on Lineform's servers.
  if (path.startsWith("server/")) throw notFound();
  let body = await c.env.FILES.get(bundleKey(deploymentId, path), "arrayBuffer");
  // Client-side routes (no extension) fall back to index.html.
  if (!body && !path.split("/").pop()!.includes(".")) {
    path = "index.html";
    body = await c.env.FILES.get(bundleKey(deploymentId, path), "arrayBuffer");
  }
  if (!body) throw notFound();
  // docs/security.md: apps talk to the Lineform API and the hosts their lineform.json declares, nothing else.
  const row = await c.env.DB.prepare("select json_extract(manifest, '$.connects') as connects from deployments where id = ?")
    .bind(deploymentId)
    .first<{ connects: string | null }>();
  const connects: Manifest["connects"] = row?.connects ? JSON.parse(row.connects) : [];

  const { origin } = new URL(c.req.url);
  // Any page of the app's, not just the first: it can be opened at another one. Only when a browser opens it, which always asks for
  // text/html: the iPhone app downloads the file, checks its hash, and has a guard of its own.
  const page = path.endsWith(".html") && c.req.header("Accept")?.includes("text/html") ? withGuard(new TextDecoder().decode(body), `<script src="/b/${sig}/${deploymentId}/${GUARD_PATH}"></script>`) : null;
  return new Response(page ?? body, {
    headers: {
      "X-DNS-Prefetch-Control": "off",
      Vary: "Accept",
      "Content-Type": contentTypeFor(path) ?? "application/octet-stream",
      "Content-Security-Policy": `${appCsp(origin, connects, origin as `http${string}`)}; frame-ancestors 'self'`,
      "X-Content-Type-Options": "nosniff",
      // Sandboxed app iframes have an opaque origin, so their module scripts and stylesheets load as CORS
      // requests. The signed, expiring URL is the access check; "*" never sends cookies.
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": path.startsWith("assets/") ? "private, max-age=3600, immutable" : "no-cache",
    },
  });
});
