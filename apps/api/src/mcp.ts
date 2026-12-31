// Building by chat (M2, docs/cli-mcp.md): a remote MCP server at /mcp for Claude.ai, Claude Code and other clients.
// OAuth 2.1 comes from @cloudflare/workers-oauth-provider (spike S3). The authorize step is Lineform's own sign-in plus
// a consent page; approving creates an access token (kind "mcp") just for that connection, and every tool calls the
// regular API with it, so agents get exactly the permissions people do. Safety (enforced here, not just in prompts):
// deploy only ever creates a draft, promote is a separate tool, data is read-only, deploys are rate limited.
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { env as workerEnv } from "cloudflare:workers";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { LOCK_FILE, sourceAdvice, type Manifest } from "@lineform/contracts";
import { z } from "zod";
import { reviewPassword, SESSION_COOKIE } from "./auth";
import type { AppEnv, Env } from "./env";
import { AGENT_GUIDE, EXAMPLES, TEMPLATE_FILES } from "./generated/template";
import { hashToken, PAT_PREFIX, randomToken } from "./tokens";

export type McpEnv = Env & { OAUTH_KV: KVNamespace; OAUTH_PROVIDER: OAuthHelpers; /** OpenAI's proof that this site is ours (docs/plugin.md). */ OPENAI_CHALLENGE?: string };
type Props = { accountId: string; token: string; origin: string };

// --- Calling our own API as the connected person ---

/** Set by index.ts: the Hono app, so tools reuse every route (and its permission checks) with the person's token. */
export let apiApp: { fetch: (req: Request, env: Env, ctx: ExecutionContext) => Response | Promise<Response> };
export const setApiApp = (app: typeof apiApp) => (apiApp = app);

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const auth = getMcpAuthContext();
  const props = auth?.props as Props | undefined;
  if (!props) throw new Error("Not connected to a Lineform account");
  const res = await apiApp.fetch(
    new Request(props.origin + path, {
      method,
      headers: { Authorization: `Bearer ${props.token}`, ...(body !== undefined && { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    workerEnv as unknown as Env,
    { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
  );
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = json?.error;
    throw new Error([err?.message ?? `HTTP ${res.status}`, ...(err?.details ?? [])].join("\n"));
  }
  return json as T;
}

const result = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failure = (e: unknown) => ({ ...result((e as Error).message), isError: true });

type App = { id: string; slug: string; name: string; role: string; liveDeploymentNumber: number | null };
type Deployment = { id: string; number: number; status: string; message: string | null; createdVia: string; live: boolean; createdAt: string; manifest: Manifest | null };

async function deploymentByNumber(appId: string, number?: number) {
  const list = await api<Deployment[]>("GET", `/v1/apps/${appId}/deployments`);
  const dep = number ? list.find((d) => d.number === number) : list[0];
  if (!dep) throw new Error(number ? `No version ${number}` : "This app has no versions yet");
  return dep;
}

// Best effort, per Worker instance (docs/cli-mcp.md: 30 deploys per hour per app).
const recentDeploys = new Map<string, number[]>();
function deployAllowed(appId: string) {
  const now = Date.now();
  const recent = (recentDeploys.get(appId) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= 30) return false;
  recentDeploys.set(appId, [...recent, now]);
  return true;
}

// The four rules (ADR-040). They reach every client through the server's instructions, and lead the guide too. Anything more
// about how to work with the person is left to the assistant.
const RULES =
  "1. Run check_build after every deploy, and fix what it reports, before saying it's done. " +
  "2. Ask the person before you promote a version: that's what everyone else sees. " +
  "3. Before that, tell them who will be able to see what people add. " +
  "4. Never ask for passwords or API keys in the chat. Keys go on the app's page, under Connections.";

const lines = (log: string | null) => (log ?? "").split("\n").filter(Boolean);

/** How long check_build waits for the person's browser to build. Clients give up on slow tools, so not longer. */
const BUILD_WAIT_MS = 20_000;

const pageLink = (appId: string) => `${(getMcpAuthContext()?.props as Props).origin}/apps/${appId}/manage`;

// What each tool does, for AIs that decide from this whether to stop and ask the person. Codex asks before every
// call to a tool that says nothing, and with these only before going live. Drafts are only ever added and nobody else sees
// them, so they don't need a yes. Going live does.
const READS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const ADDS = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
/** Changes something other people see or wrote. */
const CHANGES = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

/** Claude Code puts long answers in a file for the AI to open afterwards, unless the tool says they're meant to be long. */
const LONG = { "anthropic/maxResultSizeChars": 500_000 };

function createServer() {
  const server = new McpServer(
    { name: "lineform", version: "1.1.0" },
    { instructions: `Lineform makes and hosts small apps that open on phones and the web. To make one: create_app, change the files it returns, deploy, check_build. To change one: get_app_source, read_guide, deploy, check_build.\n${RULES}` },
  );

  server.registerResource(
    "app-guide",
    "lineform://docs/sdk",
    { title: "How to build a Lineform app", description: "The app guide: files, lineform.json, the SDK, the UI kit, npm packages and native feel.", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: AGENT_GUIDE }] }),
  );

  server.registerPrompt(
    "build_app",
    { title: "Build an app", description: "Make a Lineform app.", argsSchema: z.object({ idea: z.string().describe("What the app should do") }) },
    ({ idea }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Use Lineform to make me an app: ${idea}\n\n${RULES}`,
          },
        },
      ],
    }),
  );

  server.registerTool(
    "list_apps",
    { title: "List your apps", annotations: { title: "List your apps", ...READS }, description: "List the person's Lineform apps (theirs and shared with them) with their role and live version number." },
    async () => {
      try {
        const r = await api<{ owned: App[]; shared: App[] }>("GET", "/v1/apps");
        return result([...r.owned, ...r.shared].map((a) => ({ id: a.id, name: a.name, slug: a.slug, role: a.role, liveVersion: a.liveDeploymentNumber })));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "create_app",
    {
      title: "Make a new app",
      annotations: { title: "Make a new app", ...ADDS },
      _meta: LONG,
      description:
        "Create a new Lineform app. Its version 1 is the template (a small React + TypeScript + Tailwind app); the files are returned so you " +
        "can change them and deploy, along with the guide to building Lineform apps.",
      inputSchema: z.object({
        name: z.string().min(1).max(40).describe("The app's name, as people will see it"),
        icon: z.string().regex(/^[a-z0-9-]{1,40}$/, "Use a Lucide icon name, like \"repeat\"").optional().describe("A Lucide icon name, like \"repeat\" or \"shopping-basket\""),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().describe("Tile color, #rrggbb"),
      }),
    },
    async ({ name, icon, color }) => {
      try {
        const app = await api<App>("POST", "/v1/apps", { name, icon, color });
        const files = { ...TEMPLATE_FILES, "lineform.json": JSON.stringify({ ...JSON.parse(TEMPLATE_FILES["lineform.json"]!), name, ...(icon && { icon }), ...(color && { color }) }, null, 2) + "\n" };
        const dep = await api<Deployment>("POST", `/v1/apps/${app.id}/deployments`, { files, message: "Template" });
        return result({ appId: app.id, name: app.name, version: dep.number, next: "Change the files and call deploy with baseVersion 1, then check_build. read_guide with examples: true has three complete apps.", files, guide: AGENT_GUIDE });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "read_guide",
    {
      title: "Read the app guide",
      annotations: { title: "Read the app guide", ...READS },
      _meta: LONG,
      description: "How to build a Lineform app: files, lineform.json, data, sharing, the UI kit, npm packages. examples: true adds three complete apps, one per way of sharing.",
      inputSchema: z.object({ examples: z.boolean().default(false) }),
    },
    async ({ examples }) => result(examples ? `${AGENT_GUIDE}\n${EXAMPLES}` : AGENT_GUIDE),
  );

  server.registerTool(
    "get_app_source",
    {
      title: "Read an app's code",
      annotations: { title: "Read an app's code", ...READS },
      _meta: LONG,
      description: "Every source file of an app version (default: the newest), to edit and deploy again.",
      inputSchema: z.object({ appId: z.string(), version: z.number().int().positive().optional() }),
    },
    async ({ appId, version }) => {
      try {
        const dep = await deploymentByNumber(appId, version);
        const { files } = await api<{ files: Record<string, string> }>("GET", `/v1/deployments/${dep.id}/source`);
        const { [LOCK_FILE]: _lock, ...own } = files; // Lineform's own notes: long, and nothing to change
        return result({ appId, version: dep.number, status: dep.status, live: dep.live, files: own });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "deploy",
    {
      title: "Save a draft",
      annotations: { title: "Save a draft", ...ADDS },
      description:
        "Save a new version of an app as a DRAFT (people keep using the live version). Pass only changed files as { path: content }, or " +
        "null to delete a file; the rest carry over from baseVersion. Returns mistakes found in the code. The draft " +
        "then builds in the person's browser, on the app's page.",
      inputSchema: z.object({
        appId: z.string(),
        baseVersion: z.number().int().positive().describe("The version your edits are based on (from create_app or get_app_source)"),
        files: z.record(z.string(), z.string().nullable()),
        message: z.string().min(1).max(200).describe("One line describing the change"),
      }),
    },
    async ({ appId, baseVersion, files, message }) => {
      try {
        if (!deployAllowed(appId)) throw new Error("Too many deploys for this app in the last hour (30). Wait a bit.");
        const base = await deploymentByNumber(appId, baseVersion);
        const dep = await api<Deployment>("POST", `/v1/apps/${appId}/deployments`, { baseDeploymentId: base.id, files, message });
        const saved = await api<{ files: Record<string, string> }>("GET", `/v1/deployments/${dep.id}/source`);
        const advice = dep.manifest ? sourceAdvice(saved.files, dep.manifest) : [];
        return result({
          version: dep.number,
          status: "saved as a draft, not built yet",
          ...(advice.length && { lookAt: advice }),
          tryIt: pageLink(appId),
          next: `Call check_build with version ${dep.number}. It builds in the person's own browser, so if they don't have Lineform open, give them the link. It only works where they're signed in.`,
        });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "check_build",
    {
      title: "Check a draft's build",
      annotations: { title: "Check a draft's build", ...READS },
      description:
        "Whether a version (default: the newest) built, the errors if it didn't, and mistakes that would break it when it runs (fixThese). Waits up to 20 seconds. Builds happen in the person's own signed-in browser, so when one is still waiting, this returns the link for them to open.",
      inputSchema: z.object({ appId: z.string(), version: z.number().int().positive().optional() }),
    },
    async ({ appId, version }) => {
      try {
        const until = Date.now() + BUILD_WAIT_MS;
        const { id } = await deploymentByNumber(appId, version);
        for (;;) {
          const dep = await api<Deployment & { buildLog: string | null }>("GET", `/v1/deployments/${id}`);
          if (dep.status === "ready") return result({ version: dep.number, status: dep.live ? "built, and live" : "built", ...(lines(dep.buildLog).length && { fixThese: lines(dep.buildLog) }), tryIt: `${(getMcpAuthContext()?.props as Props).origin}/apps/${appId}/preview/${dep.id}` });
          if (dep.status === "failed") return result({ version: dep.number, status: "didn't build", errors: lines(dep.buildLog), next: `Fix these and deploy again with baseVersion ${dep.number}.` });
          if (Date.now() >= until)
            return result({ version: dep.number, status: "waiting to build", open: pageLink(appId), next: "Builds happen in the person's browser. Give them this link, ask them to keep it open, and wait until they say they have. It only works in a browser where they're signed in to Lineform. Then call check_build again." });
          await new Promise((r) => setTimeout(r, 1500));
        }
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "list_versions",
    { title: "List an app's versions", annotations: { title: "List an app's versions", ...READS }, description: "An app's versions, newest first: number, status, message, where it came from, and which is live.", inputSchema: z.object({ appId: z.string() }) },
    async ({ appId }) => {
      try {
        const list = await api<Deployment[]>("GET", `/v1/apps/${appId}/deployments`);
        return result(list.map((d) => ({ version: d.number, status: d.status, message: d.message, from: d.createdVia, live: d.live, at: d.createdAt })));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "promote",
    {
      title: "Make a version live",
      annotations: { title: "Make a version live", ...CHANGES },
      description: "Make a built version live. It replaces the version everyone using the app has.",
      inputSchema: z.object({ appId: z.string(), version: z.number().int().positive() }),
    },
    async ({ appId, version }) => {
      try {
        const dep = await deploymentByNumber(appId, version);
        if (dep.status === "failed") throw new Error(`Version ${version} didn't build. check_build has the errors.`);
        if (dep.status !== "ready") throw new Error(`Version ${version} isn't built yet. Ask the person to open ${pageLink(appId)} first.`);
        await api("POST", `/v1/apps/${appId}/promote`, { deploymentId: dep.id });
        return result(`Version ${version} is live.`);
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "get_runtime_errors",
    { title: "See an app's errors", annotations: { title: "See an app's errors", ...READS }, description: "Errors people hit in the app in the last 30 days, grouped by message, with versions and stacks.", inputSchema: z.object({ appId: z.string() }) },
    async ({ appId }) => {
      try {
        return result((await api<{ errors: unknown[] }>("GET", `/v1/apps/${appId}/errors`)).errors);
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "get_server_log",
    {
      title: "See an app's server log",
      annotations: { title: "See an app's server log", ...READS },
      description: "What the app's own server (server/index.ts) printed with console.log, its errors, and each webhook and scheduled job, newest first.",
      inputSchema: z.object({ appId: z.string(), env: z.enum(["prod", "preview"]).default("prod").describe("prod: the live version. preview: drafts and live previews") }),
    },
    async ({ appId, env }) => {
      try {
        return result((await api<{ calls: unknown[] }>("GET", `/v1/apps/${appId}/server/calls?env=${env}`)).calls.slice(0, 40));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "list_requests",
    {
      title: "List requested changes",
      annotations: { title: "List requested changes", ...READS },
      description:
        "Changes people asked for in the person's apps (anyone in an app can ask). Open ones by default, newest first.",
      inputSchema: z.object({ appId: z.string().optional().describe("One app, or omit for every app"), status: z.enum(["open", "done", "dismissed"]).default("open") }),
    },
    async ({ appId, status }) => {
      try {
        const path = appId ? `/v1/apps/${appId}/requests?status=${status}` : `/v1/requests?status=${status}`;
        return result((await api<{ requests: unknown[] }>("GET", path)).requests);
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "resolve_request",
    {
      title: "Close a requested change",
      annotations: { title: "Close a requested change", ...CHANGES },
      description: "Mark a request done (it's built and live) or dismissed (not doing it). Everyone in the app sees the change.",
      inputSchema: z.object({ appId: z.string(), requestId: z.string(), status: z.enum(["done", "dismissed", "open"]) }),
    },
    async ({ appId, requestId, status }) => {
      try {
        return result(await api("PATCH", `/v1/apps/${appId}/requests/${requestId}`, { status }));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "query_data",
    {
      title: "Read an app's data",
      annotations: { title: "Read an app's data", ...READS },
      description: "Read-only sample of an app's saved documents (to see real data shapes). env 'prod' is live data, only what the person sees in the app: other people's private items are left out. 'preview' is test data.",
      inputSchema: z.object({ appId: z.string(), collection: z.string(), env: z.enum(["prod", "preview"]).default("prod") }),
    },
    async ({ appId, collection, env }) => {
      try {
        const r = await api<{ items: Record<string, unknown>[] }>("GET", `/v1/apps/${appId}/data/${collection}?env=${env}`);
        return result(r.items.slice(0, 20).map(({ ownerName: _, ...doc }) => doc));
      } catch (e) {
        return failure(e);
      }
    },
  );

  return server;
}

export const mcpHandler = createMcpHandler(createServer);

// --- The authorize step: Lineform sign-in, then consent ---

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const shell = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><style>
body{font:16px/1.5 system-ui,-apple-system,sans-serif;max-width:26rem;margin:3rem auto;padding:0 1.25rem;color:#0f172a;background:#fff}
h1{font-size:1.35rem;margin:0 0 .5rem}.muted{color:#475569}.box{border:1px solid #e2e8f0;border-radius:14px;padding:1rem;margin:1.25rem 0}
button,.btn{display:inline-block;padding:.75rem 1.2rem;font:inherit;font-weight:600;border-radius:12px;border:0;text-decoration:none;cursor:pointer}
.allow{background:#0f172a;color:#fff}.deny{background:#e2e8f0;color:#0f172a}input{width:100%;box-sizing:border-box;padding:.7rem;font:inherit;border:1px solid #cbd5e1;border-radius:10px}
@media(prefers-color-scheme:dark){body{background:#0b0f14;color:#e5e7eb}.box{border-color:#1f2937}.muted{color:#9ca3af}.allow{background:#fff;color:#0f172a}.deny{background:#1f2937;color:#e5e7eb}}
</style></head><body>${body}</body></html>`;

export const authorizeRoutes = new Hono<{ Bindings: McpEnv } & Pick<AppEnv, "Variables">>();

async function signedInAccount(db: D1Database, session: string | undefined) {
  if (!session) return null;
  return db
    .prepare("select a.id, a.email from sessions s join accounts a on a.id = s.account_id where s.token_hash = ? and s.expires_at > ?")
    .bind(await hashToken(session), new Date().toISOString())
    .first<{ id: string; email: string }>();
}

// OpenAI checks this before it lists the plugin. It must be the token and nothing else.
authorizeRoutes.get("/.well-known/openai-apps-challenge", (c) => (c.env.OPENAI_CHALLENGE ? c.text(c.env.OPENAI_CHALLENGE.trim()) : c.text("Not found", 404)));

authorizeRoutes.get("/authorize", async (c) => {
  const oauth = c.env.OAUTH_PROVIDER;
  const account = await signedInAccount(c.env.DB, getCookie(c, SESSION_COOKIE));
  const here = new URL(c.req.url);
  if (!account) {
    const back = here.pathname + here.search;
    const google = c.env.GOOGLE_CLIENT_ID ? `<a class="btn allow" href="/v1/auth/google/start?surface=web&return=${encodeURIComponent(back)}">Continue with Google</a>` : "";
    const dev =
      c.env.DEV_AUTH === "1"
        ? `<form onsubmit="event.preventDefault();fetch('/v1/auth/dev-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:this.email.value,surface:'web'})}).then(()=>location.reload())"><p><input name="email" type="email" placeholder="Email (dev sign-in)" required></p><button class="allow">Sign in</button></form>`
        : "";
    // For the people at OpenAI who review the plugin: they can't get past a code sent to somebody's phone.
    const review = reviewPassword(c.env)
      ? `<details class="muted"><summary>Reviewer sign-in</summary><form onsubmit="event.preventDefault();fetch('/v1/auth/review-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:this.username.value,password:this.password.value,surface:'web'})}).then(r=>r.ok?location.reload():r.json().then(j=>{this.querySelector('[role=alert]').textContent=j.error.message}))"><p><input name="username" autocomplete="username" aria-label="Username" placeholder="Username" required></p><p><input name="password" type="password" autocomplete="current-password" aria-label="Password" placeholder="Password" required></p><p role="alert"></p><button class="allow">Sign in</button></form></details>`
      : "";
    return c.html(shell("Sign in to Lineform", `<h1>Sign in to Lineform</h1><p class="muted">to connect it to your AI assistant.</p><div class="box">${google}${dev || (google ? "" : "<p>No sign-in method is set up on this server.</p>")}</div>${review}`));
  }
  // Opened by hand, to sign in: there's nothing to connect.
  if (!here.searchParams.has("client_id")) return c.redirect("/");
  const req = await oauth.parseAuthRequest(c.req.raw).catch((e: unknown) => (console.warn("authorize:", (e as Error).message), null));
  if (!req) return c.html(shell("This link didn't work", `<h1>This link didn't work</h1><p class="muted">It may be old or incomplete. Go back to your AI assistant and connect Lineform again.</p>`), 400);
  const details = await oauth.describeConsent(req);
  const consent = await oauth.beginConsent(req);
  const name = escape(details.clientName);
  const html = shell(
    `Connect ${details.clientName} to Lineform`,
    `<h1>Allow ${name} to manage your Lineform apps?</h1>
<p class="muted">${details.clientDomain ? `From <strong>${escape(details.clientDomain)}</strong>.` : "This app registered itself; its name isn't verified."} Signed in as <strong>${escape(account.email)}</strong>.</p>
<div class="box"><p>It will be able to:</p><ul><li>list your apps and read their code</li><li>create apps and save draft versions</li><li>make a version live, when you ask it to</li><li>read your apps' data and errors (not change data)</li></ul></div>
${details.redirectIsLoopback ? "<p><strong>This sends access to a program on your computer.</strong> Continue only if you just started connecting from it.</p>" : ""}
<form method="post"><input type="hidden" name="handle" value="${escape(consent.handle)}">${details.scope.map((s) => `<input type="hidden" name="scope" value="${escape(s)}">`).join("")}
<button class="allow" name="decision" value="approve">Allow</button> <button class="deny" name="decision" value="deny">Deny</button></form>
<p class="muted" style="font-size:.85rem">You can disconnect it later in Account.</p>`,
  );
  const res = c.html(html);
  consent.headers.forEach((v, k) => res.headers.append(k, v));
  return res;
});

authorizeRoutes.post("/authorize", async (c) => {
  const oauth = c.env.OAUTH_PROVIDER;
  const account = await signedInAccount(c.env.DB, getCookie(c, SESSION_COOKIE));
  if (!account) return c.text("Your Lineform sign-in expired. Go back and try again.", 401);
  const form = await c.req.formData();
  const handle = String(form.get("handle"));
  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(c.req.raw, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(c.req.raw, handle, { scope: form.getAll("scope").map(String) });
  // A revocable access token just for this connection; the tools act with it.
  const token = randomToken(PAT_PREFIX);
  const client = (await oauth.describeConsent(approved.request)).clientName;
  await c.env.DB.prepare("insert into access_tokens (id, account_id, kind, token_hash, label) values (?, ?, 'mcp', ?, ?)")
    .bind(crypto.randomUUID(), account.id, await hashToken(token), client.slice(0, 60))
    .run();
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: account.id,
    metadata: { label: client },
    scope: approved.request.scope,
    props: { accountId: account.id, token, origin: new URL(c.req.url).origin } satisfies Props,
  });
  approved.headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
});
