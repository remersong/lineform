import { contentTypeFor } from "@euclid/contracts";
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

/** docs/security.md: apps may only talk to the Euclid API. */
export function bundleCsp(apiOrigin: string) {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${apiOrigin}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

export const bundleKey = (deploymentId: string, path: string) => `bundle:${deploymentId}:${path}`;

export const bundleRoutes = new Hono<AppEnv>();

bundleRoutes.get("/:sig/:deploymentId/*", async (c) => {
  const { sig, deploymentId } = c.req.param();
  if (!(await verifyBundleSegment(c.env.APP_TOKEN_SECRET, sig, deploymentId))) throw forbidden("Link expired or invalid");

  const prefix = `/b/${sig}/${deploymentId}/`;
  let path = decodeURIComponent(c.req.path.slice(prefix.length)) || "index.html";
  let body = await c.env.FILES.get(bundleKey(deploymentId, path), "arrayBuffer");
  // Client-side routes (no extension) fall back to index.html.
  if (!body && !path.split("/").pop()!.includes(".")) {
    path = "index.html";
    body = await c.env.FILES.get(bundleKey(deploymentId, path), "arrayBuffer");
  }
  if (!body) throw notFound();

  return new Response(body, {
    headers: {
      "Content-Type": contentTypeFor(path) ?? "application/octet-stream",
      "Content-Security-Policy": bundleCsp(new URL(c.req.url).origin),
      "X-Content-Type-Options": "nosniff",
      // Sandboxed app iframes have an opaque origin, so their module scripts and stylesheets load as CORS
      // requests. The signed, expiring URL is the access check; "*" never sends cookies.
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": path.startsWith("assets/") ? "private, max-age=3600, immutable" : "no-cache",
    },
  });
});
