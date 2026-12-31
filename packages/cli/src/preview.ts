// `lineform preview`: the app from this folder at a local address, rebuilt on every save, with test data. The page asks this
// process for short-lived preview tokens, so the account's own token never reaches a browser.
import { watch } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { appCsp, contentTypeFor, SERVER_FILE, type Manifest, GUARD, withGuard } from "@lineform/contracts";
import { buildFolder, LocalError, type Api, type App, type Project } from "@lineform/local";
import CLIENT from "preview-client-code";

// Unlike the real shells, the frame shares this page's origin: AI tools' browsers show nothing in an opaque-origin frame, and
// can't read or press anything in it. All it could reach here is this process, which only hands out preview tokens.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview</title><style>
*{box-sizing:border-box}html,body{height:100%;margin:0}body{display:flex;flex-direction:column;align-items:center;gap:10px;padding:14px;background:#ececee;color:#141416;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
header{width:390px;max-width:100%;display:flex;gap:10px;align-items:baseline}#name{font-weight:700}#note{color:#5f5f66;font-size:13px}
iframe{width:390px;max-width:100%;height:844px;max-height:calc(100vh - 62px);border:0;border-radius:34px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.18)}
#problem{width:390px;max-width:100%;padding:12px 14px;border-radius:12px;background:#fff;border:2px solid #c62828}#problem[hidden]{display:none}#problem b{color:#c62828}pre{margin:6px 0 0;white-space:pre-wrap;font:12.5px/1.5 ui-monospace,Menlo,Consolas,monospace}
@media(prefers-color-scheme:dark){body{background:#121214;color:#eee}#note{color:#a2a2aa}#problem{background:#1d1d20}iframe{background:#000}}
.bare header{display:none}.bare{padding:0!important}.bare iframe{border-radius:0;box-shadow:none;width:100%;max-height:none;flex:1}
@media(max-width:480px){body{padding:0;gap:0}header{padding:8px 12px}iframe{border-radius:0;height:100%;max-height:none;flex:1}}
</style></head><body><header><span id="name"></span><span id="note"></span></header><div id="problem" role="alert" hidden><b id="problem-title"></b><pre id="problem-text"></pre></div><iframe id="frame" title="The app" sandbox="allow-scripts allow-forms allow-same-origin"></iframe><script type="module" src="/client.js"></script></body></html>`;

export type PreviewOptions = { project: Project; api: Api; port: number; portFixed: boolean; watching?: boolean; print?: (line: string) => void };

export async function startPreview({ project, api, port, portFixed, watching = true, print = console.log }: PreviewOptions) {
  const [app, me] = await Promise.all([api.get<App>(`/v1/apps/${project.config.appId}`), api.get<{ id: string; displayName: string | null; picture?: string | null }>("/v1/me")]);
  let buildId = 0;
  let files: Record<string, Uint8Array> = {};
  let manifest: Manifest | null = null;
  let errors: string[] | null = null;
  let warnings: string[] = [];

  // The app's server code runs on Lineform, with test data: each build that changed it is sent before it's shown.
  let sent: string | null = null;
  async function sendServer(built: Record<string, Uint8Array>, forManifest: Manifest) {
    const code = built[SERVER_FILE] ? new TextDecoder().decode(built[SERVER_FILE]) : null;
    const session = JSON.stringify([forManifest, code]);
    if (sent === session) return;
    await api.post(`/v1/apps/${app.id}/dev-token`, { manifest: forManifest, server: code });
    sent = session;
  }
  let lastCall = -1;
  async function printServerLog() {
    if (!(SERVER_FILE in files)) return;
    const { calls } = await api.get<{ calls: { id: number; name: string; error: string | null; lines: { level: string; text: string }[] }[] }>(`/v1/apps/${app.id}/server/calls?env=preview&after=${Math.max(lastCall, 0)}`);
    if (lastCall >= 0) for (const c of [...calls].reverse()) for (const l of c.lines.length ? c.lines : [{ level: "error", text: c.error ?? "" }]) print(`[server ${l.level}] ${c.name}: ${l.text}`);
    lastCall = Math.max(lastCall, calls[0]?.id ?? 0); // the first check only finds where we are
  }

  let running: Promise<void> | null = null;
  let again = false;
  async function rebuild(): Promise<void> {
    if (running) return void (again = true);
    running = (async () => {
      const started = Date.now();
      const { result } = await buildFolder(project.dir);
      if (result.ok) {
        await sendServer(result.files, result.manifest);
        ({ files, manifest, warnings } = result);
        errors = null;
        buildId++;
        print(`Built in ${Date.now() - started} ms${warnings.length ? `, ${warnings.length} to look at:\n${warnings.map((w) => `  ${w}`).join("\n")}` : ""}`);
      } else {
        errors = result.errors;
        print(`Doesn't build:\n${errors.map((e) => `  ${e}`).join("\n")}`);
      }
    })().catch((e: Error) => void ((errors = [e.message]), print(e.message)));
    await running;
    running = null;
    if (again) {
      again = false;
      await rebuild();
    }
  }
  await rebuild();
  await printServerLog().catch(() => {});
  const serverLog = watching && setInterval(() => void printServerLog().catch(() => {}), 2000);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = watching && watch(project.dir, { recursive: true }, (_e, file) => {
    if (!file || !/^(lineform\.json|index\.html|(src|server)([/\\]|$))/.test(String(file))) return;
    clearTimeout(timer);
    timer = setTimeout(() => void rebuild(), 120);
  });

  const json = (res: ServerResponse, status: number, body: unknown) => res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
  const read = async (req: IncomingMessage) => {
    let text = "";
    for await (const chunk of req) if ((text += chunk).length > 20_000) break;
    return text;
  };

  const server = createServer(async (req, res) => {
    const at = (server.address() as { port: number }).port;
    // Only as localhost, so another site's name can't be pointed at this process (DNS rebinding).
    if (![`localhost:${at}`, `127.0.0.1:${at}`].includes(req.headers.host ?? "")) return void res.writeHead(403).end();
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    try {
      if (url.pathname === "/") return void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(PAGE);
      if (url.pathname === "/client.js") return void res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" }).end(CLIENT);
      if (url.pathname === "/favicon.ico") return void res.writeHead(204).end();
      if (url.pathname.startsWith("/app/")) {
        const p = decodeURIComponent(url.pathname.slice(5)) || "index.html";
        if (p === "_guard.js") return void res.writeHead(200, { "Content-Type": "text/javascript" }).end(GUARD);
        const body = Object.hasOwn(files, p) ? files[p] : undefined;
        if (!body) return void res.writeHead(404).end();
        return void res
          .writeHead(200, {
            "Content-Type": contentTypeFor(p) ?? "application/octet-stream",
            "Content-Security-Policy": appCsp(api.baseUrl, manifest?.connects ?? []), // the same policy as a saved version
            "Cache-Control": "no-store",
          })
          .end(p.endsWith(".html") ? withGuard(Buffer.from(body).toString(), '<script src="/app/_guard.js"></script>') : body);
      }
      if (req.headers["x-lineform"] !== "1") return void res.writeHead(403).end();
      if (url.pathname === "/state")
        return void json(res, 200, {
          buildId, errors, warnings, apiUrl: api.baseUrl, device: manifest?.device ?? [],
          user: { id: me.id, displayName: me.displayName, picture: me.picture },
          app: { id: app.id, name: app.name, role: app.role, env: "preview", deploymentNumber: 0 },
        });
      if (url.pathname === "/token" && req.method === "POST") {
        const t = await api.post<{ appToken: string; appTokenExpiresAt: string }>(`/v1/apps/${app.id}/dev-token`, { manifest });
        return void json(res, 200, { token: t.appToken, expiresAt: t.appTokenExpiresAt });
      }
      if (url.pathname === "/log" && req.method === "POST") {
        const { level, text } = JSON.parse(await read(req)) as { level: string; text: string };
        print(`[app ${String(level).slice(0, 5)}] ${String(text).slice(0, 2000)}`);
        return void json(res, 200, {});
      }
      res.writeHead(404).end();
    } catch (e) {
      json(res, 500, { error: (e as Error).message });
    }
  });

  const listen = (p: number) => new Promise<boolean>((ok, no) => {
    server.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? ok(false) : no(new LocalError(`Can't open port ${p} (${e.message}). Allow this command to listen on this computer.`))));
    server.listen(p, "127.0.0.1", () => ok(true));
  });
  let p = port;
  while (!(await listen(p))) {
    if (portFixed || p > port + 20) throw new LocalError(`Port ${p} is in use. Pick another with --port.`);
    p++;
  }
  return {
    url: `http://localhost:${(server.address() as { port: number }).port}`,
    printServerLog,
    close: () => {
      if (serverLog) clearInterval(serverLog);
      if (watcher) watcher.close();
      clearTimeout(timer);
      server.closeAllConnections();
      server.close();
    },
  };
}
