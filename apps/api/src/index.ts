import { Hono } from "hono";
import { z } from "zod";
import { appRoutes } from "./apps";
import { authRoutes, requireAccount } from "./auth";
import { bundleRoutes } from "./bundles";
import { dataRoutes, dataViewerRoutes, errorRoutes, exportRoutes } from "./data";
import { deploymentRoutes } from "./deployments";
import type { AppEnv } from "./env";
import { onError, onNotFound, parseJson } from "./errors";
import { googleRoutes } from "./google";
import { integrationRoutes, serviceRoutes } from "./integrations";
import { inviteRoutes, memberRoutes } from "./members";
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
app.route("/v1/invites", inviteRoutes);
app.route("/v1", deploymentRoutes);
app.route("/b", bundleRoutes);
app.route("/v1/data", dataRoutes);
app.route("/v1/errors", errorRoutes);
app.route("/v1/exports", exportRoutes);
app.route("/v1/services", serviceRoutes);

app.get("/v1/me", requireAccount, (c) => c.json(c.get("account")));

// CLI personal access token. Shown once; only its hash is stored.
app.post("/v1/tokens", requireAccount, async (c) => {
  const { label } = await parseJson(c.req.raw, z.object({ label: z.string().trim().min(1).max(60) }));
  const token = randomToken(PAT_PREFIX);
  await c.env.DB.prepare("insert into access_tokens (id, account_id, kind, token_hash, label) values (?, ?, 'cli', ?, ?)")
    .bind(crypto.randomUUID(), c.get("account").id, await hashToken(token), label)
    .run();
  return c.json({ token }, 201);
});

export default app;
