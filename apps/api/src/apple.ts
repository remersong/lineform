// Sign in with Apple on the iPhone (ADR-048). The hub gets an identity token from iOS and sends it here. It comes from the phone, not
// straight from Apple, so its signature is checked against Apple's published keys.
import { Hono } from "hono";
import { z } from "zod";
import { accountForIdentity, createSession } from "./auth";
import type { AppEnv } from "./env";
import { ApiError, invalid, parseJson, unauthorized } from "./errors";
import { hashToken } from "./tokens";

const ISSUER = "https://appleid.apple.com";
const KEYS_URL = "https://appleid.apple.com/auth/keys";
/** Tokens are made for one app: ours. */
const AUDIENCE = "dev.lineform.hub";

const Header = z.object({ alg: z.literal("RS256"), kid: z.string() });
const Claims = z.object({
  iss: z.literal(ISSUER),
  aud: z.literal(AUDIENCE),
  sub: z.string().min(1),
  exp: z.number(),
  nonce: z.string(),
  email: z.email().optional(),
  email_verified: z.union([z.boolean(), z.enum(["true", "false"])]).optional(),
});
type Key = JsonWebKey & { kid: string };

let known: { keys: Key[]; at: number } | null = null;
async function keyFor(kid: string) {
  const find = () => known?.keys.find((k) => k.kid === kid);
  // Apple changes its keys now and then: look again for one we don't know, but at most once a minute.
  const age = known ? Date.now() - known.at : Infinity;
  if (age > 86400_000 || (!find() && age > 60_000)) {
    const res = await fetch(KEYS_URL).catch(() => null);
    if (!res?.ok) throw new ApiError(502, "service_unreachable", "Couldn't reach Apple. Try again.");
    known = { keys: ((await res.json()) as { keys: Key[] }).keys, at: Date.now() };
  }
  return find();
}

const bytes = (part: string) => Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part))) as unknown;

/** What Apple says about this person, or null if the token isn't Apple's, isn't for us, is old, or is for another sign-in. */
async function verified(token: string, nonce: string) {
  const [head, body, signature, extra] = token.split(".");
  if (!head || !body || !signature || extra !== undefined) return null;
  let header, claims, sig;
  try {
    header = Header.safeParse(json(head));
    claims = Claims.safeParse(json(body));
    sig = bytes(signature);
  } catch {
    return null;
  }
  if (!header.success || !claims.success) return null;
  const jwk = await keyFor(header.data.kid);
  if (!jwk) return null;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
  if (!(await crypto.subtle.verify(algorithm.name, key, sig, new TextEncoder().encode(`${head}.${body}`)))) return null;
  if (claims.data.exp * 1000 < Date.now() || claims.data.nonce !== (await hashToken(nonce))) return null;
  return claims.data;
}

export const appleRoutes = new Hono<AppEnv>();

appleRoutes.post("/", async (c) => {
  const body = await parseJson(
    c.req.raw,
    z.object({
      identityToken: z.string().max(5000),
      /** What the hub made up for this sign-in. Apple's token holds its SHA-256. */
      nonce: z.string().min(16).max(200),
      /** Apple tells the hub their name the first time only, and never puts it in the token. */
      name: z.string().trim().max(80).optional(),
    }),
  );
  const claims = await verified(body.identityToken, body.nonce);
  if (!claims) throw unauthorized("Apple's sign-in didn't check out. Try again.");
  const email = String(claims.email_verified) === "true" ? claims.email : undefined;
  const accountId = await accountForIdentity(c.env.DB, "apple_sub", claims.sub, email, body.name);
  if (!accountId) throw invalid("Apple didn't share an email address for you");
  const session = await createSession(c.env.DB, accountId, "ios");
  return c.json({ accountId, token: session.token, expiresAt: session.expires });
});
