// Requests from an app to its own backend (ADR-031, docs/backends.md): /v1/server/<appId>/<path>, with the app token.
// The token decides the app, env, version and caller; the backend gets them in headers this route sets itself.
import { SERVER_FILE, type Manifest } from "@lineform/contracts";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { bundleKey } from "./bundles";
import { manifestFor, requireAppToken, type DataEnv } from "./data";
import { ApiError, forbidden } from "./errors";
import { runServer } from "./server-runtime";
import { DEV_DEPLOYMENT } from "./tokens";

const MAX_BODY_BYTES = 1024 * 1024;

export const serverRoutes = new Hono<DataEnv>();
serverRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"], maxAge: 86400 }));
serverRoutes.use("*", requireAppToken);

serverRoutes.all("/:appId/*", async (c) => {
  const claims = c.get("claims");
  if (claims.app !== c.req.param("appId")) throw forbidden("This token is for a different app");
  if (claims.dep === DEV_DEPLOYMENT) throw new ApiError(409, "no_server", "The live preview doesn't run the app's server yet. Save a draft and try it");

  const code = await c.env.FILES.get(bundleKey(claims.dep, SERVER_FILE));
  if (code === null) throw new ApiError(404, "no_server", "This version of the app has no server (server/index.ts)");
  const manifest = (await manifestFor(c.env.DB, claims)) as Manifest | null;
  const account = await c.env.DB.prepare("select display_name, email from accounts where id = ?").bind(claims.sub).first<{ display_name: string | null; email: string }>();

  const incoming = c.req.raw;
  if (Number(incoming.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) throw new ApiError(413, "too_large", "Requests to an app's server are limited to 1 MB");
  const prefix = `/v1/server/${claims.app}`;
  const url = new URL(incoming.url);
  const headers = new Headers();
  // Pass the content headers through; never the caller's credentials or anything claiming to come from Lineform.
  for (const [k, v] of incoming.headers) if (!/^(authorization|cookie|x-lineform-.*|host|cf-.*)$/i.test(k)) headers.set(k, v);
  headers.set("x-lineform-kind", "request");
  headers.set("x-lineform-user", JSON.stringify({ id: claims.sub, name: account?.display_name?.trim() || account?.email.split("@")[0] || "", role: claims.role }));
  const request = new Request(`https://server.internal${url.pathname.slice(prefix.length) || "/"}${url.search}`, {
    method: incoming.method,
    headers,
    body: incoming.method === "GET" || incoming.method === "HEAD" ? undefined : await incoming.arrayBuffer(),
  });

  try {
    const res = await runServer(
      c.env,
      c.executionCtx as ExecutionContext,
      { id: claims.dep, code: async () => code, connects: manifest?.connects ?? [], services: manifest?.services, scope: { appId: claims.app, env: claims.env, deploymentId: claims.dep, space: claims.space, user: claims.sub, origin: url.origin } },
      request,
    );
    const out = new Headers(res.headers);
    out.delete("set-cookie");
    return new Response(res.body, { status: res.status, headers: out });
  } catch (e) {
    // Limits (CPU, subrequests) and load failures surface here.
    throw new ApiError(502, "server_failed", `The app's server didn't finish: ${e instanceof Error ? e.message : String(e)}`);
  }
});
