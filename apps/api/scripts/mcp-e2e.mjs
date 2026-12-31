// Plays an MCP client like Claude against a running API with dev sign-in (local): discovery → registration → Lineform
// sign-in → consent → token (PKCE) → MCP session → the tools a chat would use. Uses a throwaway account and deletes
// its app at the end. Usage: node scripts/mcp-e2e.mjs [baseUrl]
const base = process.argv[2] ?? "http://localhost:8787";
const redirectUri = "http://localhost:9999/callback";
const b64url = (buf) => Buffer.from(buf).toString("base64url");
const step = (msg) => console.log(`• ${msg}`);
const fail = (msg) => {
  console.log(`FAIL: ${msg}`);
  process.exit(1);
};

// Sign in as a throwaway person (the browser's session cookie).
const login = await fetch(`${base}/v1/auth/dev-login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `mcp-${Date.now()}@example.com`, surface: "web" }) });
const session = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

if ((await fetch(`${base}/mcp`, { method: "POST" })).status !== 401) fail("/mcp should need a token");
const resource = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
const as = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
const reg = await (await fetch(as.registration_endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Claude (test)", redirect_uris: [redirectUri], token_endpoint_auth_method: "none" }) })).json();
step("discovery and client registration");

const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
const authUrl = new URL(as.authorization_endpoint);
for (const [k, v] of Object.entries({ response_type: "code", client_id: reg.client_id, redirect_uri: redirectUri, scope: "apps", state: "s", code_challenge: b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))), code_challenge_method: "S256", resource: resource.resource })) authUrl.searchParams.set(k, v);

const signedOut = await (await fetch(authUrl)).text();
if (!signedOut.includes("Sign in to Lineform")) fail("signed-out authorize should ask to sign in");
const consent = await fetch(authUrl, { headers: { Cookie: session } });
const html = await consent.text();
const handle = html.match(/name="handle" value="([^"]+)"/)?.[1];
if (!handle || !html.includes("Allow Claude (test) to manage your Lineform apps?")) fail("consent page");
step("authorize: asks to sign in, then shows consent for the signed-in person");
const cookies = [session, ...consent.headers.getSetCookie().map((c) => c.split(";")[0])].join("; ");
const approved = await fetch(authUrl, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Origin: base }, body: new URLSearchParams({ handle, scope: "apps", decision: "approve" }) });
const code = new URL(approved.headers.get("location")).searchParams.get("code");
const token = await (await fetch(as.token_endpoint, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: reg.client_id, code_verifier: verifier, resource: resource.resource }) })).json();
if (!token.access_token) fail(`token: ${JSON.stringify(token)}`);
step("approved and got an access token");

let mcpSession = null;
let id = 0;
async function rpc(method, params = {}) {
  const res = await fetch(`${base}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(mcpSession && { "Mcp-Session-Id": mcpSession }) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
  mcpSession = res.headers.get("mcp-session-id") ?? mcpSession;
  const body = await res.text();
  const json = body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))?.slice(6);
  return json ? JSON.parse(json) : { raw: body };
}
const call = async (name, args = {}) => {
  const r = await rpc("tools/call", { name, arguments: args });
  const text = r.result?.content?.[0]?.text ?? JSON.stringify(r);
  return { error: !!r.result?.isError, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};

await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "0" } });
const listed = (await rpc("tools/list")).result.tools;
const tools = listed.map((t) => t.name);
const unlabelled = listed.filter((t) => typeof t.annotations?.readOnlyHint !== "boolean").map((t) => t.name);
if (unlabelled.length) fail(`tools that don't say what they do: ${unlabelled.join(", ")}`);
const untitled = listed.filter((t) => !t.title || t.annotations?.title !== t.title).map((t) => t.name);
if (untitled.length) fail(`tools without a title for people: ${untitled.join(", ")}`);
if (listed.filter((t) => t.annotations.destructiveHint).map((t) => t.name).join() !== "promote,resolve_request") fail("only promote and resolve_request affect other people");
step(`tools: ${tools.join(", ")}`);
const guide = (await rpc("resources/read", { uri: "lineform://docs/sdk" })).result.contents[0].text;
if (!guide.includes("@lineform/ui")) fail("guide resource");
step(`guide resource (${guide.length} chars)`);

const created = await call("create_app", { name: "Chat-built tally", icon: "calculator" });
if (created.error) fail(created.text);
const appId = created.json.appId;
if (!created.json.guide?.includes("Four rules")) fail("create_app should return the guide");
step(`create_app → version ${created.json.version} with ${Object.keys(created.json.files).length} template files`);

const bad = await call("deploy", { appId, baseVersion: 1, files: { "../evil.ts": "x", "lineform.json": "{ not json" }, message: "broken" });
if (!bad.error) fail("a bad deploy should fail");
step(`deploy with mistakes → errors for the agent: ${bad.text.split("\n").slice(0, 2).join(" | ")}`);

const manifest = JSON.stringify({ name: "Chat-built tally", icon: "calculator", color: "#7c3aed", collections: { taps: { access: "private" } } });
const app = `import { lineform } from "@lineform/sdk";\nimport { useQuery } from "@lineform/sdk/react";\nexport function App() {\n  const { data } = useQuery("taps");\n  return <button className="m-6 rounded-2xl bg-violet-600 px-6 py-4 text-2xl text-white" onClick={() => lineform.data.insert("taps", { at: Date.now() })}>Tally: {data?.length ?? 0}</button>;\n}\n`;
const good = await call("deploy", { appId, baseVersion: 1, files: { "lineform.json": manifest, "src/App.tsx": app }, message: "A tally counter" });
if (good.error) fail(good.text);
step(`deploy → version ${good.json.version} (${good.json.status}), try it at ${good.json.tryIt}`);

const asWeb = (method, path, body) => fetch(base + path, { method, headers: { Cookie: session, Origin: base, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
const waiting = await call("check_build", { appId });
if (waiting.json?.status !== "waiting to build" || !waiting.json.open) fail(`check_build before a build: ${waiting.text}`);
step("check_build before anyone opened the page → says to open the link");
const typo = await call("deploy", { appId, baseVersion: 2, files: { "src/App.tsx": app.replace('useQuery("taps")', 'useQuery("tapps")') }, message: "A typo" });
const noticed = typo.json?.lookAt?.find((l) => l.includes('"tapps"'));
if (!noticed) fail(`deploy should notice an undeclared collection: ${typo.text}`);
step(`deploy with an undeclared collection → "${noticed.slice(0, 70)}…"`);
const v3 = (await (await asWeb("GET", `/v1/apps/${appId}/deployments`)).json())[0];
setTimeout(() => void asWeb("POST", `/v1/deployments/${v3.id}/bundle/fail`, { buildLog: "src/App.tsx:4:9: Something is wrong" }), 2500);
const broken = await call("check_build", { appId, version: 3 });
if (broken.json?.errors?.[0] !== "src/App.tsx:4:9: Something is wrong") fail(`check_build after a failed build: ${broken.text}`);
step("check_build waits, then returns the build's errors");

const versions = await call("list_versions", { appId });
step(`list_versions → ${versions.json.map((v) => `v${v.version} ${v.status}`).join(", ")}`);
const early = await call("promote", { appId, version: 2 });
if (!early.error) fail("promoting an unbuilt version should be refused");
step(`promote before it's built → refused: "${early.text.slice(0, 60)}…"`);
const source = await call("get_app_source", { appId });
step(`get_app_source → version ${source.json.version}, App.tsx has the tally: ${source.json.files["src/App.tsx"].includes("Tally")}`);
step(`get_runtime_errors → ${(await call("get_runtime_errors", { appId })).text.slice(0, 20)}`);
step(`query_data → ${(await call("query_data", { appId, collection: "taps" })).text.slice(0, 20)}`);
if (!(await call("read_guide", { examples: true })).text.includes("Turns")) fail("read_guide with examples");
const log = await call("get_server_log", { appId });
if (log.error) fail(`get_server_log: ${log.text}`);
const asked = await asWeb("POST", `/v1/apps/${appId}/requests`, { text: "A reset button" });
if (!asked.ok) fail(`asking for a change: ${asked.status} ${await asked.text()}`);
const requests = await call("list_requests", { appId });
if (requests.json?.length !== 1) fail(`list_requests: ${requests.text}`);
const closed = await call("resolve_request", { appId, requestId: requests.json[0].id, status: "done" });
if (closed.error || (await call("list_requests", { appId })).json.length) fail(`resolve_request: ${closed.text}`);
step("read_guide, get_server_log, list_requests and resolve_request");
step(`list_apps → ${(await call("list_apps")).json.map((a) => a.name).join(", ")}`);

await fetch(`${base}/v1/apps/${appId}`, { method: "DELETE", headers: { Cookie: session } });
console.log("PASS");
