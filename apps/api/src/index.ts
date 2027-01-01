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
import { hookRoutes, runDueSchedules, serverAdminRoutes, serverRoutes } from "./server";
import { liveRoutes } from "./live";
import { appSpaceRoutes, spaceRoutes } from "./spaces";
import { connectionRoutes } from "./connections";
import { myRequestRoutes, requestRoutes } from "./requests";
import { deploymentRoutes } from "./deployments";
import type { AppEnv } from "./env";
import { onError, onNotFound, parseJson } from "./errors";
import { appleRoutes } from "./apple";
import { googleRoutes } from "./google";
import { integrationRoutes, serviceRoutes } from "./integrations";
import { authorizeRoutes, mcpHandler, setApiApp, type McpEnv } from "./mcp";
import { copyLinkRoutes, copyRoutes } from "./copies";
import { blockRoutes } from "./blocks";
import { permissionRoutes } from "./permissions";
import { appReportRoutes, moderationRoutes, profileReportRoutes, reportRoutes } from "./reports";
import { friendRoutes } from "./friends";
import { invitationRoutes } from "./invitations";
import { meRoutes, pictureRoutes, profileRoutes } from "./profiles";
import { appMemberRoutes, inviteRoutes, memberRoutes, myJoinRequestRoutes } from "./members";
import { myAgeRoutes, tidyAges } from "./my-age";
import { macRoutes } from "./mac-install";
import { filmRoutes } from "./films";
import { signInLinkRoutes } from "./sign-in-links";
import { startRoutes } from "./start";
import { forgetGuests, guestLinkRoutes, guestRoutes } from "./guests";
import { AGENT_GUIDE, EXAMPLES, TEMPLATE_FILES } from "./generated/template";
import { hashToken, PAT_PREFIX, randomToken } from "./tokens";

const app = new Hono<AppEnv>();

app.onError(onError);
app.notFound(onNotFound);

app.route("/v1/auth", authRoutes);
app.route("/v1/auth/google", googleRoutes);
app.route("/v1/auth/link", signInLinkRoutes);
app.route("/v1/auth/apple", appleRoutes);
app.route("/v1/apps", appRoutes);
app.route("/v1/apps", integrationRoutes);
app.route("/v1/apps", dataViewerRoutes);
app.route("/v1/apps", memberRoutes);
app.route("/v1/apps", requestRoutes);
app.route("/v1/requests", myRequestRoutes);
app.route("/v1/ideas", ideaRoutes);
app.route("/v1/connections", connectionRoutes);
app.route("/v1/blocks", blockRoutes);
app.route("/v1/apps", appReportRoutes);
app.route("/v1/apps", permissionRoutes);
app.route("/v1/apps", guestLinkRoutes);
app.route("/v1/apps", copyLinkRoutes);
app.route("/v1/copies", copyRoutes);
app.route("/v1/guest", guestRoutes);
app.route("/v1/moderation", moderationRoutes);
app.route("/v1/reports", reportRoutes);
app.route("/v1/join-requests", myJoinRequestRoutes);
app.route("/v1/apps", spaceRoutes);
app.route("/v1/spaces", appSpaceRoutes);
app.route("/v1/invites", inviteRoutes);
app.route("/v1/members", appMemberRoutes);
app.route("/v1/cards", cardRoutes);
app.route("/v1/card-data", cardDataRoutes);
app.route("/v1", deploymentRoutes);
app.route("/b", bundleRoutes);
app.route("/v1/data", dataRoutes);
app.route("/v1/server", serverRoutes);
app.route("/v1/apps", serverAdminRoutes);
app.route("/hooks", hookRoutes);
app.route("/v1/live", liveRoutes);
app.route("/v1/errors", errorRoutes);
app.route("/v1/exports", exportRoutes);
app.route("/v1/services", serviceRoutes);

app.route("/v1/me/age", myAgeRoutes);
app.route("/v1/me", meRoutes);
app.route("/v1/pictures", pictureRoutes);
app.route("/v1/profiles", profileRoutes);
app.route("/v1/profiles", profileReportRoutes);
app.route("/v1/friends", friendRoutes);
app.route("/v1/invitations", invitationRoutes);

// The template a new app starts from, plus the guides AI tools read: the same one under the two names they look for, and the
// examples. For the helper, and "Download the folder" on /start, which works before signing in: it's all in the public repo anyway.
app.get("/v1/template", (c) => c.json({ files: { ...TEMPLATE_FILES, "AGENTS.md": AGENT_GUIDE, "CLAUDE.md": AGENT_GUIDE, "EXAMPLES.md": EXAMPLES } }));

app.route("/", startRoutes);
app.route("/", macRoutes);
app.route("/films", filmRoutes);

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

// /mcp needs an OAuth token (docs/cli-mcp.md); every other request goes to the API above, unchanged.
const provider = new OAuthProvider<McpEnv>({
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

export default {
  fetch: (request, env, ctx) => provider.fetch(request, env, ctx),
  // Every minute (wrangler.jsonc "triggers"): the apps' scheduled jobs.
  scheduled: (event, env, ctx) => {
    const at = new Date(event.scheduledTime);
    if (at.getUTCHours() === 9 && at.getUTCMinutes() === 0) ctx.waitUntil(Promise.all([forgetGuests(env.DB), tidyAges(env, ctx)]));
    return runDueSchedules(env, ctx);
  },
} satisfies ExportedHandler<McpEnv>;

// The server-code runtime's entrypoints (ADR-031); the Worker Loader reaches them through ctx.exports.
export { Outbound } from "./server-runtime";
export { LiveHub } from "./live";
