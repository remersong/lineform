import { sign, verify } from "hono/jwt";
import type { Role } from "./env";

// Opaque credentials are random and stored only as SHA-256 hashes. The prefix tells the auth middleware what it is. Only its
// middle part counts, so the ones people already have outlive a change of name (docs/renaming.md).
export const SESSION_PREFIX = "lf_ses_";
export const PAT_PREFIX = "lf_pat_";
export const INVITE_PREFIX = "lf_inv_";
/** A link that gives someone their own copy of an app (copies.ts). */
export const COPY_PREFIX = "lf_cpy_";
/** Guests (ADR-047): the link someone was given, and the session it gave their browser. */
export const GUEST_LINK_PREFIX = "lf_gln_";
export const GUEST_SESSION_PREFIX = "lf_gst_";
export const tokenKind = (token: string) => token.match(/^[a-z]+_(ses|pat|inv)_/)?.[1] as "ses" | "pat" | "inv" | undefined;

export const SESSION_TTL_DAYS = 30;
export const APP_TOKEN_TTL_SECONDS = 15 * 60;

export function randomToken(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return prefix + btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// App tokens: short-lived JWTs scoped to one app, env, user and role (docs/security.md, invariant 1).
/**
 * `dep` is a deployment id, or DEV_DEPLOYMENT for a live-preview session (manifest from dev_manifests). `space` is set
 * only in "spaces" apps (ADR-033): the space this session reads and writes, and `role` is the role in that space.
 * A guest's token (ADR-047) has the role "guest", their guest id as `sub`, and in `gs` the session it came from, which is checked on
 * every call.
 */
export type AppTokenClaims = { sub: string; app: string; env: "prod" | "preview"; role: Role | "guest"; dep: string; space?: string; gs?: string };

export const DEV_DEPLOYMENT = "dev";

export async function signAppToken(claims: AppTokenClaims, secret: string, now = Math.floor(Date.now() / 1000)) {
  return sign({ ...claims, typ: "app", iat: now, exp: now + APP_TOKEN_TTL_SECONDS }, secret, "HS256");
}

export async function verifyAppToken(token: string, secret: string): Promise<AppTokenClaims | null> {
  try {
    const payload = await verify(token, secret, "HS256");
    if (payload.typ !== "app") return null;
    return payload as unknown as AppTokenClaims;
  } catch {
    return null;
  }
}

export const looksLikeJwt = (token: string) => token.split(".").length === 3;
