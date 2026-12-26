// Plays the part of an MCP client (like Claude): discovery → dynamic registration → authorize with the passphrase
// → token exchange with PKCE → MCP initialize → tool calls. Usage: tsx scripts/e2e.ts [baseUrl] [passphrase]
const base = process.argv[2] ?? "http://localhost:8787";
const passphrase = process.argv[3] ?? "local-test-passphrase";
const redirectUri = "http://localhost:9999/callback";

const b64url = (buf: ArrayBuffer | Uint8Array) =>
  Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString("base64url");

// 1. Unauthenticated request → 401 pointing at resource metadata
const challenge = await fetch(`${base}/mcp`, { method: "POST" });
console.log("1. unauthenticated /mcp →", challenge.status, challenge.headers.get("www-authenticate"));

const resourceMeta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
const asMeta = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
console.log("   resource:", resourceMeta.resource, "| registration:", asMeta.registration_endpoint);

// 2. Dynamic client registration
const reg = await (
  await fetch(asMeta.registration_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "e2e script", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" }),
  })
).json();
console.log("2. registered client", reg.client_id);

// 3. Authorize: GET consent page, POST passphrase
const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
const challengeStr = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
const authUrl = new URL(asMeta.authorization_endpoint);
Object.entries({
  response_type: "code",
  client_id: reg.client_id,
  redirect_uri: redirectUri,
  scope: "apps",
  state: "xyz",
  code_challenge: challengeStr,
  code_challenge_method: "S256",
  resource: resourceMeta.resource,
}).forEach(([k, v]) => authUrl.searchParams.set(k, v));
const consent = await fetch(authUrl, { redirect: "manual" });
const html = await consent.text();
const cookie = consent.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const handle = html.match(/name="handle" value="([^"]+)"/)?.[1];
console.log("3. consent page", consent.status, handle ? "(has handle)" : html.slice(0, 300));

const form = new URLSearchParams({ handle: handle!, scope: "apps", passphrase, decision: "approve" });
const approved = await fetch(authUrl, {
  method: "POST",
  redirect: "manual",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: base },
  body: form,
});
const location = approved.headers.get("location");
console.log("   approve →", approved.status, location?.slice(0, 80));
const code = new URL(location!).searchParams.get("code")!;

// 4. Token exchange
const tokenRes = await fetch(asMeta.token_endpoint, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: reg.client_id,
    code_verifier: verifier,
    resource: resourceMeta.resource,
  }),
});
const token = await tokenRes.json();
console.log("4. token", tokenRes.status, token.access_token ? "(access_token ok)" : token);

// 5. MCP over streamable HTTP
let session: string | null = null;
let id = 0;
async function rpc(method: string, params: unknown = {}) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(session ? { "Mcp-Session-Id": session } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  session = res.headers.get("mcp-session-id") ?? session;
  const body = await res.text();
  const json = body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))?.slice(6);
  return { status: res.status, json: json ? JSON.parse(json) : body };
}

const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "e2e", version: "0" },
});
console.log("5. initialize", init.status, init.json.result?.serverInfo ?? init.json);
const tools = await rpc("tools/list");
console.log("   tools:", tools.json.result?.tools?.map((t: { name: string }) => t.name) ?? tools.json);

const call = async (name: string, args: unknown) => {
  const r = await rpc("tools/call", { name, arguments: args });
  return r.json.result?.content?.[0]?.text ?? JSON.stringify(r.json);
};
console.log("   whoami →", await call("whoami", {}));
const files = {
  "lineform.json": JSON.stringify({ name: "Meds", collections: { doses: { access: "private" } } }),
  "src/main.tsx": "export {}",
};
console.log("   deploy →", await call("deploy", { app: "e2e-test", files, message: "first" }));
console.log("   deploy (bad path) →", await call("deploy", { app: "e2e-test", files: { "../x.ts": "x" }, message: "bad" }));
console.log("   get_app_source →", (await call("get_app_source", { app: "e2e-test" })).slice(0, 120));
console.log("   list_apps →", await call("list_apps", {}));
