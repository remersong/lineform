// The shell side of the bridge (docs/sdk.md): answers one app iframe's messages. Apps are untrusted, so every
// message is checked against its source window and validated before use.
import type { InitPayload, Msg, Theme } from "@euclid/bridge";
import { AppMessage } from "@euclid/bridge/schemas";
import { api, type Account, type App, type Launch } from "./api";

type Options = {
  iframe: HTMLIFrameElement;
  app: App;
  account: Account;
  launch: Launch;
  previewDeploymentId?: string;
  onHome: () => void;
  onTitle: (title: string) => void;
  onStarted: () => void;
  onAppError: (message: string) => void;
};

export const currentTheme = (): Theme => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function hostBridge(opts: Options) {
  const { iframe, app, account, launch } = opts;
  let token = launch.appToken;
  let tokenExpiresAt = launch.appTokenExpiresAt;
  let nextId = 0;

  // The iframe has an opaque origin, so "*" is the only possible target; only that window receives it.
  const post = (msg: Omit<Msg, "v" | "id">) => iframe.contentWindow?.postMessage({ v: 1, id: `s${++nextId}`, ...msg }, "*");
  const reply = (to: string, payload: unknown) => post({ type: "reply", replyTo: to, payload });
  const replyError = (to: string, code: string, message: string) => reply(to, { error: { code, message } });

  async function onMessage(e: MessageEvent) {
    if (e.source !== iframe.contentWindow) return;
    const parsed = AppMessage.safeParse(e.data);
    if (!parsed.success) return;
    const msg = parsed.data;
    switch (msg.type) {
      case "hello": {
        const init: InitPayload = {
          token,
          tokenExpiresAt,
          apiUrl: location.origin,
          user: { id: account.id, displayName: account.displayName, email: account.email },
          app: { id: app.id, name: app.name, role: launch.role, env: launch.env, deploymentNumber: launch.deployment.number },
          surface: "web",
          theme: currentTheme(),
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          locale: navigator.language,
        };
        post({ type: "init", payload: init });
        opts.onStarted();
        break;
      }
      case "token.refresh":
        try {
          const fresh = await api.token(app.id, opts.previewDeploymentId);
          token = fresh.appToken;
          tokenExpiresAt = fresh.appTokenExpiresAt;
          reply(msg.id, { token, tokenExpiresAt });
        } catch (err) {
          replyError(msg.id, "token_refresh_failed", (err as Error).message);
        }
        break;
      case "shell.home":
        opts.onHome();
        break;
      case "shell.setTitle":
        opts.onTitle(msg.payload.title);
        break;
      case "error.report":
        opts.onAppError(msg.payload.message);
        // Record it ourselves only if the app couldn't reach /v1/errors.
        if (!msg.payload.recorded) {
          fetch("/v1/errors", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ message: msg.payload.message, stack: msg.payload.stack, context: { surface: "web", via: "bridge" } }),
          }).catch(() => {});
        }
        break;
      case "reminders.list":
        reply(msg.id, { supported: false, permission: "denied", reminders: [] });
        break;
      case "reminders.set":
      case "reminders.markDone":
      case "reminders.remove":
        replyError(msg.id, "unsupported", "Reminders are only available in the Euclid iPhone app");
        break;
    }
  }

  const media = matchMedia("(prefers-color-scheme: dark)");
  const onTheme = () => post({ type: "theme.changed", payload: { theme: currentTheme() } });

  window.addEventListener("message", onMessage);
  media.addEventListener("change", onTheme);
  return () => {
    window.removeEventListener("message", onMessage);
    media.removeEventListener("change", onTheme);
  };
}
