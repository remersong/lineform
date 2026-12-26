// Spike S3: a remote MCP server with OAuth that Claude (web, desktop, iOS) can connect to as a custom connector.
// Tools mirror the shape of the real ones in docs/cli-mcp.md. `deploy` validates and stores source but does not
// build it: the free Workers plan can't run the S2 builder.
import { OAuthProvider, type ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { env as workerEnv } from "cloudflare:workers";
import { z } from "zod";

interface Env {
  OAUTH_KV: KVNamespace;
  DATA: KVNamespace;
  OAUTH_PROVIDER: import("@cloudflare/workers-oauth-provider").OAuthHelpers;
  MCP_RESOURCE: string;
  S3_PASSPHRASE: string; // wrangler secret
}

// Module-scope bindings, for code that runs outside a request handler's arguments (the tools).
const env = workerEnv as unknown as Env;

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

type Deployment = {
  app: string;
  number: number;
  message: string;
  files: Record<string, string>;
  bytes: number;
  createdAt: string;
  clientId?: string;
};

function validate(files: Record<string, string>) {
  const errors: string[] = [];
  let bytes = 0;
  for (const [path, content] of Object.entries(files)) {
    bytes += content.length;
    if (path.startsWith("/") || path.split("/").some((s) => s === ".." || s === "." || s === ""))
      errors.push(`Invalid path "${path}"`);
    else if (!["lineform.json", "index.html"].includes(path) && !/^src\/.+\.(tsx|ts|jsx|js|css|json)$/.test(path))
      errors.push(`Unsupported file "${path}"`);
  }
  if (!("lineform.json" in files)) errors.push("Missing lineform.json");
  if (!("src/main.tsx" in files)) errors.push("Missing src/main.tsx");
  if (bytes > MAX_SOURCE_BYTES) errors.push(`Source is ${bytes} bytes; the limit is ${MAX_SOURCE_BYTES}`);
  return { errors, bytes };
}

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
});

async function latest(app: string): Promise<Deployment | null> {
  const n = Number((await env.DATA.get(`app:${app}:latest`)) ?? 0);
  return n ? env.DATA.get<Deployment>(`app:${app}:dep:${n}`, "json") : null;
}

// Every tool call is logged so we can see exactly what Claude sent (sizes, file lists, timing).
async function log(tool: string, detail: Record<string, unknown>) {
  const at = new Date().toISOString();
  await env.DATA.put(`log:${at}:${crypto.randomUUID().slice(0, 8)}`, JSON.stringify({ at, tool, ...detail }), {
    expirationTtl: 60 * 60 * 24 * 14,
  });
}

function createServer() {
  const server = new McpServer({ name: "lineform-spike", version: "0.1.0" });

  server.registerTool(
    "whoami",
    { description: "Show which Lineform account this connection is signed in as." },
    async (context) => {
      const auth = getMcpAuthContext();
      await log("whoami", { clientId: context.http?.authInfo?.clientId });
      return text({ user: auth?.props.userId, clientId: context.http?.authInfo?.clientId });
    },
  );

  server.registerTool(
    "list_apps",
    { description: "List the user's Lineform apps and their latest deployment number." },
    async () => {
      const keys = await env.DATA.list({ prefix: "app:" });
      const apps = keys.keys.filter((k) => k.name.endsWith(":latest")).map((k) => k.name.split(":")[1]);
      const out = await Promise.all(apps.map(async (app) => ({ app, latest: (await latest(app!))?.number ?? 0 })));
      await log("list_apps", { count: out.length });
      return text(out);
    },
  );

  server.registerTool(
    "get_app_source",
    {
      description: "Get every source file of an app's latest deployment, so you can edit it and deploy again.",
      inputSchema: z.object({ app: z.string().describe("App name, e.g. 'meds'") }),
    },
    async ({ app }) => {
      const dep = await latest(app);
      await log("get_app_source", { app, found: !!dep });
      if (!dep) return { ...text(`No app named "${app}". Use deploy to create it.`), isError: true };
      return text({ app, deployment: dep.number, files: dep.files });
    },
  );

  server.registerTool(
    "deploy",
    {
      description:
        "Deploy a new version of a Lineform app as a preview. Pass every changed file as { path: content } and set a " +
        "file to null to delete it; unchanged files carry over from the latest deployment. A new app needs " +
        "lineform.json and src/main.tsx (React + TypeScript + Tailwind). Note: this spike stores the source but does " +
        "not build it.",
      inputSchema: z.object({
        app: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).describe("App name: lowercase letters, digits and dashes"),
        files: z.record(z.string(), z.string().nullable()).describe("Changed files: path → content, or null to delete"),
        message: z.string().max(200).describe("One line describing the change"),
      }),
    },
    async ({ app, files, message }, context) => {
      const t = Date.now();
      const base = await latest(app);
      const merged: Record<string, string> = { ...(base?.files ?? {}) };
      for (const [path, content] of Object.entries(files)) {
        if (content === null) delete merged[path];
        else merged[path] = content;
      }
      const { errors, bytes } = validate(merged);
      const changed = Object.keys(files);
      await log("deploy", { app, changed, totalFiles: Object.keys(merged).length, bytes, errors });
      if (errors.length) return { ...text({ ok: false, errors }), isError: true };

      const number = (base?.number ?? 0) + 1;
      const dep: Deployment = {
        app,
        number,
        message,
        files: merged,
        bytes,
        createdAt: new Date().toISOString(),
        clientId: context.http?.authInfo?.clientId,
      };
      await env.DATA.put(`app:${app}:dep:${number}`, JSON.stringify(dep));
      await env.DATA.put(`app:${app}:latest`, String(number));
      return text({
        ok: true,
        app,
        deployment: number,
        changedFiles: changed,
        totalFiles: Object.keys(merged).length,
        bytes,
        build: "skipped (spike S3 stores source only)",
        ms: Date.now() - t,
      });
    },
  );

  return server;
}

const mcpHandler = createMcpHandler(createServer);

// --- Consent + passphrase page. The passphrase stands in for real Lineform sign-in. ---

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(details: ConsentDescription, handle: string, error?: string) {
  const name = escape(details.clientName);
  const origin = details.clientDomain
    ? `Published by <strong>${escape(details.clientDomain)}</strong>.`
    : "This app registered itself; its name is not verified.";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect ${name} to Lineform</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1rem; color: #0f172a; background: #fff; }
  h1 { font-size: 1.3rem; } .muted { color: #475569; } .err { color: #b91c1c; }
  input[type=password] { width: 100%; padding: .7rem; font-size: 1rem; border: 1px solid #cbd5e1; border-radius: .6rem; box-sizing: border-box; }
  button { padding: .7rem 1.2rem; font-size: 1rem; border-radius: .6rem; border: 0; margin-right: .5rem; }
  .allow { background: #0f766e; color: #fff; } .deny { background: #e2e8f0; color: #0f172a; }
</style></head><body>
<h1>Allow ${name} to manage your Lineform apps?</h1>
<p class="muted">${origin} Access will be sent to <strong>${escape(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? "<p><strong>This sends access to an app on your computer.</strong> Continue only if you just started connecting from it.</p>" : ""}
<p class="muted">It will be able to list your apps, read their source and deploy previews.</p>
${error ? `<p class="err">${escape(error)}</p>` : ""}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  ${details.scope.map((s) => `<input type="hidden" name="scope" value="${escape(s)}">`).join("")}
  <p><label>Lineform passphrase<br><input type="password" name="passphrase" autocomplete="current-password" autofocus></label></p>
  <p><button class="allow" name="decision" value="approve">Allow</button><button class="deny" name="decision" value="deny">Deny</button></p>
</form></body></html>`;
}

async function timingSafeEqual(a: string, b: string) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

const authHandler = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/") return new Response("Lineform spike S3 MCP server. Connect a client to /mcp.");
    if (url.pathname !== "/authorize") return new Response("Not found", { status: 404 });
    const oauth = env.OAUTH_PROVIDER;

    if (request.method === "GET") {
      const req = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(req);
      const consent = await oauth.beginConsent(req);
      consent.headers.set("Content-Type", "text/html; charset=utf-8");
      return new Response(page(details, consent.handle), { headers: consent.headers });
    }

    const form = await request.formData();
    const handle = String(form.get("handle"));
    if (form.get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    if (!env.S3_PASSPHRASE || !(await timingSafeEqual(String(form.get("passphrase") ?? ""), env.S3_PASSPHRASE))) {
      return new Response("Wrong passphrase. Go back and try again.", { status: 403 });
    }
    const approved = await oauth.approveConsent(request, handle, { scope: form.getAll("scope").map(String) });
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: "owner",
      metadata: {},
      scope: approved.request.scope,
      props: { userId: "owner" },
    });
    approved.headers.set("Location", redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  },
};

export default new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: {
    fetch(request: Request, env: Env, ctx: ExecutionContext) {
      return mcpHandler(request, env, ctx);
    },
  },
  defaultHandler: authHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  clientIdMetadataDocumentEnabled: true,
  scopesSupported: ["apps"],
  requiredScopes: ["apps"],
  resourceMetadata: { resource: env.MCP_RESOURCE },
});
