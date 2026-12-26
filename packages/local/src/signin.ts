// Sign in through the browser (Google), for the CLI and desktop app: listen on a loopback port, open the browser to
// the server's Google flow, receive the session at http://127.0.0.1:<port>/callback, and trade it for a long-lived
// access token for this device.
import { createServer } from "node:http";
import { hostname } from "node:os";
import { Api } from "./api";
import { LocalError } from "./config";

export async function signInMethods(apiUrl: string) {
  return new Api(apiUrl).get<{ dev: boolean; google: boolean }>("/v1/auth/methods");
}

export async function browserSignIn(apiUrl: string, openUrl: (url: string) => void | Promise<void>, label = `Lineform on ${hostname()}`) {
  const session = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") return void res.writeHead(404).end();
      const token = url.searchParams.get("token");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><meta charset="utf-8"><title>Lineform</title><body style="font:16px system-ui;display:grid;place-items:center;height:90vh">` +
          (token ? "<p>You're signed in. You can close this tab.</p>" : "<p>Sign-in didn't finish. Try again.</p>"),
      );
      server.close();
      clearTimeout(timer);
      if (token) resolve(token);
      else reject(new LocalError("Sign-in was cancelled"));
    });
    const timer = setTimeout(() => {
      server.close();
      reject(new LocalError("Sign-in timed out after 5 minutes"));
    }, 5 * 60_000);
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as { port: number }).port;
      void openUrl(`${apiUrl}/v1/auth/google/start?surface=cli&port=${port}`);
    });
  });
  const api = new Api(apiUrl, session);
  const { token } = await api.post<{ token: string }>("/v1/tokens", { label });
  const me = await new Api(apiUrl, token).get<{ id: string; email: string; displayName: string | null; picture?: string | null }>("/v1/me");
  return { token, me };
}
