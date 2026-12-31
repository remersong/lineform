// Live data (ADR-032): one hub per app, env and space that apps connect to over a WebSocket. Every write tells the hub which
// collection changed; the hub tells everyone connected, and they refetch through the normal access rules. Messages
// never carry data, so nothing private can leak through them.
import { DurableObject } from "cloudflare:workers";
import { Hono } from "hono";
import { guestIn } from "./guest-access";
import { looksLikeJwt, verifyAppToken } from "./tokens";
import type { AppEnv, Env } from "./env";

const PROTOCOL = "lineform";

type Attachment = { exp: number };

export class LiveHub extends DurableObject<Env> {
  /** A new connection, already authenticated by the route below; it stays open (hibernating) until it closes. */
  override async fetch(request: Request) {
    const exp = Number(new URL(request.url).searchParams.get("exp"));
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ exp } satisfies Attachment);
    // Keepalives are answered without waking the hub.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": PROTOCOL } });
  }

  /** Tells everyone connected that a collection changed. Connections whose token expired are closed instead. */
  notify(collection: string) {
    const message = JSON.stringify({ type: "change", collection });
    const now = Date.now() / 1000;
    for (const ws of this.ctx.getWebSockets()) {
      const { exp } = (ws.deserializeAttachment() as Attachment | null) ?? { exp: 0 };
      try {
        if (exp < now) ws.close(4001, "Token expired");
        else ws.send(message);
      } catch {}
    }
  }

  override webSocketMessage() {}
  override webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {}
  }
}

// Apps with one group keep the original hub name; each space in a "spaces" app has its own hub (ADR-033).
const hub = (env: Env, app: string, appEnv: string, space?: string) => env.LIVE.get(env.LIVE.idFromName(space ? `${app}:${appEnv}:${space}` : `${app}:${appEnv}`));

/** Call after a write; never fails the write. Use with waitUntil. */
export async function notifyChange(env: Env, app: string, appEnv: string, collection: string, space?: string) {
  try {
    await hub(env, app, appEnv, space).notify(collection);
  } catch {}
}

/**
 * Someone joined, left or connected: apps refresh their member lists (lineform.people.onChange, useMembers, which
 * listen for "_people") and their data, since in a connections app who you're connected with decides what you see. "*"
 * means "everything changed" to the SDK, so it covers both.
 */
export async function notifyPeople(env: Env, app: string, space?: string | null) {
  await Promise.all(["prod", "preview"].map((e) => notifyChange(env, app, e, "*", space ?? undefined)));
}

/** GET /v1/live with `Upgrade: websocket`. The app token comes as the second subprotocol: ["lineform", token]. */
export const liveRoutes = new Hono<AppEnv>();
liveRoutes.get("/", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") return c.json({ error: { code: "invalid_request", message: "Expected a WebSocket" } }, 426);
  const protocols = (c.req.header("Sec-WebSocket-Protocol") ?? "").split(",").map((p) => p.trim());
  const token = protocols[0] === PROTOCOL ? protocols[1] : undefined;
  const claims = token && looksLikeJwt(token) ? await verifyAppToken(token, c.env.APP_TOKEN_SECRET) : null;
  if (!claims || (claims.role === "guest" && !(await guestIn(c.env.DB, claims)))) return c.json({ error: { code: "unauthorized", message: "App token required" } }, 401);
  const exp = JSON.parse(atob(token!.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))).exp as number;
  return hub(c.env, claims.app, claims.env, claims.space).fetch(new Request(`https://live.internal/?exp=${exp}`, { headers: c.req.raw.headers }));
});
