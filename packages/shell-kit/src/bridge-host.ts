// The shell side of the bridge (docs/sdk.md), shared by the web shell, its live preview and the desktop app's live
// preview: answers one app iframe's messages. Apps are untrusted, so every message is checked against its source
// window and validated before use.
import type { ConnectReply, GuestState, InitPayload, Msg, PickedPerson, ReportReply, SheetText, Theme } from "@lineform/bridge";
import { AppMessage } from "@lineform/bridge/schemas";
import { showDialog } from "./dialog";

export type Token = { token: string; expiresAt: string };

export type BridgeHostOptions = {
  iframe: HTMLIFrameElement;
  apiUrl: string;
  token: Token;
  /** A fresh token when the app asks (the SDK refreshes before expiry). */
  refreshToken: () => Promise<Token>;
  /** As the app may know them: no name or picture if they don't share those with it (ADR-046). */
  user: Omit<InitPayload["user"], "email">;
  app: InitPayload["app"];
  onHome?: () => void;
  onTitle?: (title: string) => void;
  onStarted?: () => void;
  onAppError?: (message: string) => void;
  /** Console output from a preview. */
  onConsole?: (level: "log" | "info" | "warn" | "error", text: string) => void;
  /** A short message for the person, e.g. "Copied to the clipboard". */
  onNotice?: (message: string) => void;
  /** Device features the app declared in lineform.json; undeclared ones are refused. */
  device?: readonly string[];
  /** The person's saved answer about this app and their location, and how to save it. Without this (previews), it's asked again each time the app starts. */
  location?: { allowed: () => boolean | null; save: (allowed: boolean) => void };
  /** The space this session is in ("spaces" apps), and how to reopen the app in another one. */
  space?: { id: string; name: string };
  openSpace?: (id: string) => Promise<void>;
  /** Someone without an account (ADR-047). `enter` starts the app again as them, or throws what to tell them. `restart`: open the link again. */
  guest?: { state: GuestState; enter: (answers: Record<string, string>) => Promise<void>; setName: (name: string) => Promise<string>; leave: () => Promise<void>; restart: () => void };
  /** The shell's people screens (ADR-033). Without them (previews), apps get "unsupported". */
  /** People joined, left or connected while the app is open. */
  onPeopleChanged?: () => void;
  people?: {
    pick: (options: { title?: string; multiple?: boolean; include?: "members" | "connections" }) => Promise<PickedPerson[]>;
    invite: (text?: SheetText) => Promise<number>;
    connect: (id: string, text?: SheetText) => Promise<ConnectReply["status"]>;
    /** The drop-in people screen. Resolves to whether anything changed. */
    open: (text?: SheetText) => Promise<boolean>;
    /** Apps' own screens: do it now, and tell the person (a short notice). */
    report: (id: string, item?: { collection: string; id: string }) => Promise<ReportReply>;
    act: (kind: "request" | "accept" | "decline" | "disconnect", id: string) => Promise<Record<string, unknown>>;
  };
};

export const currentTheme = (): Theme => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function hostBridge(opts: BridgeHostOptions) {
  const { iframe } = opts;
  let { token, expiresAt } = opts.token;
  let nextId = 0;

  // Each app has to ask for itself (ADR-046); the browser then asks once for the whole site. One question at a time.
  let answered: boolean | null = null;
  let asking: Promise<boolean> | null = null;
  const mayUseLocation = () => {
    const known = opts.location ? opts.location.allowed() : answered;
    if (known !== null) return Promise.resolve(known);
    return (asking ??= showDialog({
      kind: "alert",
      title: `Let ${opts.app.name} use your location?`,
      message: "You can change this later in the app's menu.",
      buttons: [{ id: "yes", label: "Allow" }, { id: "no", label: "Don't allow", style: "cancel" }],
    }).then((id) => {
      asking = null;
      if (id) {
        answered = id === "yes";
        opts.location?.save(answered);
      }
      return id === "yes";
    }));
  };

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
          tokenExpiresAt: expiresAt,
          apiUrl: opts.apiUrl,
          user: { ...opts.user, email: "" },
          app: opts.app,
          surface: "web",
          theme: currentTheme(),
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
          locale: navigator.language,
          ...(opts.space && { space: opts.space }),
          ...(opts.guest && { guest: opts.guest.state }),
        };
        post({ type: "init", payload: init });
        opts.onStarted?.();
        break;
      }
      case "token.refresh":
        try {
          ({ token, expiresAt } = await opts.refreshToken());
          reply(msg.id, { token, tokenExpiresAt: expiresAt });
        } catch (err) {
          replyError(msg.id, "token_refresh_failed", (err as Error).message);
        }
        break;
      case "shell.home":
        opts.onHome?.();
        break;
      case "shell.setTitle":
        opts.onTitle?.(msg.payload.title);
        break;
      case "error.report":
        opts.onAppError?.(msg.payload.message);
        // Record it ourselves only if the app couldn't reach /v1/errors.
        if (!msg.payload.recorded) {
          fetch(`${opts.apiUrl}/v1/errors`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ message: msg.payload.message, stack: msg.payload.stack, context: { surface: "web", via: "bridge" } }),
          }).catch(() => {});
        }
        break;
      case "device.location":
        if (!opts.device?.includes("location")) {
          replyError(msg.id, "not_declared", 'Add "device": ["location"] to lineform.json to use location');
          break;
        }
        if (!(await mayUseLocation())) {
          replyError(msg.id, "permission_denied", `Location is off for ${opts.app.name}. It can be turned on in the app's menu.`);
          break;
        }
        navigator.geolocation.getCurrentPosition(
          (p) => reply(msg.id, { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
          (err) => replyError(msg.id, err.code === err.PERMISSION_DENIED ? "permission_denied" : "location_unavailable", err.message),
          { timeout: 30_000, maximumAge: 60_000 },
        );
        break;
      case "haptics.impact":
      case "haptics.notification":
      case "haptics.selection":
        // Browsers on iPhone have no haptics; Android's vibrate is the closest thing.
        navigator.vibrate?.(msg.type === "haptics.notification" ? [12, 60, 12] : 10);
        break;
      case "ui.dialog":
        reply(msg.id, { buttonId: await showDialog(msg.payload) });
        break;
      case "console":
        opts.onConsole?.(msg.payload.level, msg.payload.text);
        break;
      case "photos.pick":
        // The SDK uses a file input on the web; only the iPhone hub answers this.
        replyError(msg.id, "unsupported", "Use a file input on the web");
        break;
      case "ui.share": {
        const { text, url } = msg.payload;
        try {
          if (navigator.share) {
            await navigator.share({ text, url });
          } else {
            await navigator.clipboard.writeText([text, url].filter(Boolean).join(" "));
            opts.onNotice?.("Copied to the clipboard");
          }
          reply(msg.id, { completed: true });
        } catch {
          reply(msg.id, { completed: false }); // dismissed, or no permission
        }
        break;
      }
      case "ui.open":
        // The tap in the app's frame counts for this page too, so the browser allows it; without a tap it's blocked.
        // `noopener` always returns null, so success can't be told apart: cut the link by hand instead.
        {
          const opened = window.open(msg.payload.url, "_blank");
          if (opened) opened.opener = null;
          reply(msg.id, { opened: !!opened });
        }
        break;
      case "spaces.open":
        if (!opts.openSpace) {
          replyError(msg.id, "unsupported", "Switching spaces isn't available here");
          break;
        }
        try {
          reply(msg.id, { ok: true });
          await opts.openSpace(msg.payload.id);
        } catch (err) {
          opts.onAppError?.((err as Error).message);
        }
        break;
      case "guest.ended":
        opts.guest?.restart();
        break;
      case "guest.enter":
      case "guest.setName":
      case "guest.leave": {
        const { guest } = opts;
        if (!guest) {
          replyError(msg.id, "unsupported", "Only for guests");
          break;
        }
        try {
          if (msg.type === "guest.setName") {
            reply(msg.id, { name: await guest.setName(msg.payload.name) });
            break;
          }
          if (msg.type === "guest.enter") {
            await guest.enter(msg.payload.answers);
            reply(msg.id, { ok: true });
          } else {
            await guest.leave();
            reply(msg.id, { ok: true });
            guest.restart();
          }
        } catch (err) {
          replyError(msg.id, (err as { code?: string }).code ?? "guest_failed", (err as Error).message);
        }
        break;
      }
      case "people.changed":
        opts.onPeopleChanged?.();
        break;
      case "people.pick":
      case "people.invite":
      case "people.connect":
      case "people.open":
      case "people.request":
      case "people.accept":
      case "people.decline":
      case "people.report":
      case "people.disconnect": {
        const people = opts.people;
        if (!people) {
          replyError(msg.id, "unsupported", "People screens aren't available in previews; open the app");
          break;
        }
        try {
          if (msg.type === "people.pick") reply(msg.id, { people: await people.pick(msg.payload) });
          else if (msg.type === "people.invite") reply(msg.id, { added: await people.invite(msg.payload) });
          else if (msg.type === "people.connect") reply(msg.id, { status: await people.connect(msg.payload.id, msg.payload) });
          else if (msg.type === "people.report") reply(msg.id, await people.report(msg.payload.id, msg.payload.item));
          else if (msg.type === "people.open") reply(msg.id, { changed: await people.open(msg.payload) });
          else reply(msg.id, await people.act(msg.type.slice("people.".length) as "request" | "accept" | "decline" | "disconnect", msg.payload.id));
        } catch (err) {
          replyError(msg.id, "people_failed", (err as Error).message);
        }
        break;
      }
      case "reminders.list":
        reply(msg.id, { supported: false, permission: "denied", reminders: [] });
        break;
      case "reminders.set":
      case "reminders.markDone":
      case "reminders.remove":
        replyError(msg.id, "unsupported", "Reminders are only available in the Lineform iPhone app");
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
