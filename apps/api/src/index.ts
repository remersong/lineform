import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { env as workerEnv } from "cloudflare:workers";
import { Hono } from "hono";
import { z } from "zod";
import { appRoutes } from "./apps";
import { authRoutes, requireAccount } from "./auth";
import { bundleRoutes } from "./bundles";
import { cardRoutes } from "./cards";
import { cardDataRoutes, dataRoutes, dataViewerRoutes, errorRoutes, exportRoutes } from "./data";
import { ideaRoutes } from "./ideas";
import { myRequestRoutes, requestRoutes } from "./requests";
import { deploymentRoutes } from "./deployments";
import type { AppEnv } from "./env";
import { onError, onNotFound, parseJson } from "./errors";
import { googleRoutes } from "./google";
import { integrationRoutes, serviceRoutes } from "./integrations";
import { authorizeRoutes, mcpHandler, setApiApp, type McpEnv } from "./mcp";
import { appMemberRoutes, inviteRoutes, memberRoutes } from "./members";
import { AGENT_GUIDE, TEMPLATE_FILES } from "./generated/template";
import { runServer } from "./server-runtime";
import { hashToken, PAT_PREFIX, randomToken } from "./tokens";

const app = new Hono<AppEnv>();

app.onError(onError);
app.notFound(onNotFound);

app.route("/v1/auth", authRoutes);
app.route("/v1/auth/google", googleRoutes);
app.route("/v1/apps", appRoutes);
app.route("/v1/apps", integrationRoutes);
app.route("/v1/apps", dataViewerRoutes);
app.route("/v1/apps", memberRoutes);
app.route("/v1/apps", requestRoutes);
app.route("/v1/requests", myRequestRoutes);
app.route("/v1/ideas", ideaRoutes);
app.route("/v1/invites", inviteRoutes);
app.route("/v1/members", appMemberRoutes);
app.route("/v1/cards", cardRoutes);
app.route("/v1/card-data", cardDataRoutes);
app.route("/v1", deploymentRoutes);
app.route("/b", bundleRoutes);
app.route("/v1/data", dataRoutes);
app.route("/v1/errors", errorRoutes);
app.route("/v1/exports", exportRoutes);
app.route("/v1/services", serviceRoutes);

app.get("/v1/me", requireAccount, (c) => c.json(c.get("account")));

// The template a new app starts from, plus the guide Claude reads (CLAUDE.md): for "Download the template" on the web.
app.get("/v1/template", requireAccount, (c) => c.json({ files: { ...TEMPLATE_FILES, "CLAUDE.md": AGENT_GUIDE } }));

// Connected tools and devices (CLI, desktop app, AI assistants via MCP): list and disconnect.
app.get("/v1/tokens", requireAccount, async (c) => {
  const { results } = await c.env.DB.prepare(
    "select id, kind, label, last_used_at, created_at from access_tokens where account_id = ? and revoked_at is null order by created_at desc",
  )
    .bind(c.get("account").id)
    .all<{ id: string; kind: string; label: string | null; last_used_at: string | null; created_at: string }>();
  return c.json({ tokens: results.map((r) => ({ id: r.id, kind: r.kind, label: r.label, lastUsedAt: r.last_used_at, createdAt: r.created_at })) });
});

app.delete("/v1/tokens/:id", requireAccount, async (c) => {
  await c.env.DB.prepare("update access_tokens set revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ? and account_id = ?")
    .bind(c.req.param("id"), c.get("account").id)
    .run();
  return c.body(null, 204);
});

// CLI personal access token. Shown once; only its hash is stored.
app.post("/v1/tokens", requireAccount, async (c) => {
  const { label } = await parseJson(c.req.raw, z.object({ label: z.string().trim().min(1).max(60) }));
  const token = randomToken(PAT_PREFIX);
  await c.env.DB.prepare("insert into access_tokens (id, account_id, kind, token_hash, label) values (?, ?, 'cli', ?, ?)")
    .bind(crypto.randomUUID(), c.get("account").id, await hashToken(token), label)
    .run();
  return c.json({ token }, 201);
});

// The MCP connector's sign-in and consent page (the OAuth provider below handles discovery, registration and tokens).
app.route("/", authorizeRoutes as unknown as Hono<AppEnv>);
setApiApp(app as unknown as Parameters<typeof setApiApp>[0]);

// App backends (ADR-031). B0 spike: runs a fixed test server against a made-up app (no real data) to prove the isolate,
// the scoped Euclid object and the egress rule on the deployed account. Signed-in only; removed in B2.
app.get("/v1/dev/server-spike", requireAccount, async (c) => {
  const code = `export default {
    async fetch(request, env) {
      const me = await env.EUCLID.whoami();
      const count = await env.EUCLID.count("notes");
      const allowed = await fetch("https://example.com/").then((r) => r.status, (e) => "error: " + e.message);
      const blocked = await fetch("https://evil.example.org/").then(async (r) => r.status + " " + (await r.text()), (e) => "error: " + e.message);
      return Response.json({ me, count, allowed, blocked, hasDB: typeof env.DB !== "undefined" });
    },
  };`;
  return runServer(c.env, c.executionCtx as ExecutionContext, { id: "spike-1", code: async () => code, connects: ["example.com"], scope: { appId: "spike-app", env: "preview" } }, c.req.raw);
});

// /mcp needs an OAuth token (docs/cli-mcp.md); every other request goes to the API above, unchanged.
export default new OAuthProvider<McpEnv>({
  apiRoute: "/mcp",
  apiHandler: { fetch: (request, env, ctx) => mcpHandler(request, env, ctx) },
  defaultHandler: app as unknown as ExportedHandler<McpEnv>,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  // Claude.ai registers with a Client ID Metadata Document; others use dynamic registration (spike S3).
  clientIdMetadataDocumentEnabled: true,
  scopesSupported: ["apps"],
  resourceMetadata: { resource: (workerEnv as unknown as { MCP_RESOURCE: string }).MCP_RESOURCE },
});

// The server-code runtime's entrypoints (ADR-031); the Worker Loader reaches them through ctx.exports.
export { EuclidBinding, Outbound } from "./server-runtime";
