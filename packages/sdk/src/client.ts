import type {
  AppToShell,
  ErrorReply,
  OpenReply,
  ConnectReply,
  InviteReply,
  PeopleReply,
  ReportReply,
  PickedPerson,
  SheetText,
  ShareReply,
  DialogOptions,
  DialogReply,
  HapticImpact,
  HapticNotification,
  InitPayload,
  LocationReply,
  PhotosReply,
  Msg,
  ReminderRule,
  RemindersListReply,
  Theme,
  TokenRefreshReply,
} from "@lineform/bridge";
import { detectTransport, type Transport } from "./transport";

export const SDK_VERSION = "0.1.0";

export class LineformError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "LineformError";
  }
}

export type Doc<T = Record<string, unknown>> = T & { id: string; ownerId: string; createdAt: string; updatedAt: string; _guest?: LastGuest };
/** The guest who changed an item last, if it was one. `name` is whatever they said, unless the app checked it. Guests don't get `link`. */
export type LastGuest = { id: string; name: string | null; link?: string };

type Scalar = string | number | boolean | null;
export type Condition = Scalar | { eq?: Scalar; ne?: Scalar; gt?: Scalar; gte?: Scalar; lt?: Scalar; lte?: Scalar; in?: Scalar[] };
export type Query = { where?: Record<string, Condition>; orderBy?: string; limit?: number; cursor?: string };
export type Page<T> = { items: Doc<T>[]; nextCursor?: string };
/** Where a new item goes: `on` the item it belongs to ("on" collections), or `to` people by id ("sent" collections). */
export type Placement = { on?: string; to?: string[] };
/** Save only if the item is still as you read it (`ifUnchanged: item.updatedAt`). Else a LineformError with code "changed". */
export type IfUnchanged = { ifUnchanged?: string };
/** Save only if there's no item with this id yet. Else a LineformError with code "exists". */
export type IfMissing = { ifMissing?: boolean };
const withOptions = (doc: Record<string, unknown>, o?: Placement & IfUnchanged & IfMissing) => ({
  ...doc,
  ...(o?.on !== undefined && { _on: o.on }),
  ...(o?.to !== undefined && { _to: o.to }),
  ...(o?.ifUnchanged !== undefined && { _ifUnchanged: o.ifUnchanged }),
  ...(o?.ifMissing && { _ifMissing: true }),
});
/** Someone in this app. `id` matches documents' `ownerId`; `connection` is how the person using the app stands with them. */
export type Member = {
  id: string;
  name: string;
  role: "owner" | "admin" | "member";
  isYou: boolean;
  connection: "you" | "connected" | "requested" | "incoming" | "none";
  /** The address of their picture, for an <img>, or null: show their initial instead. */
  picture?: string | null;
  /** Someone suggested ("findPeople": "suggestions"): how many friends in this app you have in common. */
  mutual?: number;
};

export type CreateOptions = {
  transport?: Transport | null;
  fetch?: typeof fetch;
  /** Where to install error handlers (window in apps). */
  errorTarget?: Pick<Window, "addEventListener"> | null;
  helloTimeoutMs?: number;
  now?: () => number;
};

const REFRESH_MARGIN_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

export function createLineform(opts: CreateOptions = {}) {
  const transport = opts.transport === undefined ? detectTransport() : opts.transport;
  const doFetch = opts.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const now = opts.now ?? Date.now;

  let init: InitPayload | null = null;
  let token = "";
  let tokenExpiresAt = 0;
  let refreshing: Promise<void> | null = null;
  let nextId = 0;
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void; timer: ReturnType<typeof setTimeout> }>();
  const themeListeners = new Set<(t: Theme) => void>();
  const guestListeners = new Set<() => void>();
  const collectionListeners = new Map<string, Set<() => void>>();

  let resolveReady!: () => void;
  let rejectReady!: (e: unknown) => void;
  const readyPromise = new Promise<void>((res, rej) => {
    resolveReady = res;
    rejectReady = rej;
  });
  readyPromise.catch(() => {}); // surfaced through ready()

  const send = <T extends keyof AppToShell>(type: T, payload?: AppToShell[T], id = `m${++nextId}`) => {
    transport?.send({ v: 1, id, type, ...(payload !== undefined && { payload }) } as Msg);
    return id;
  };

  function request<R>(type: keyof AppToShell, payload?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<R> {
    if (!transport) return Promise.reject(new LineformError("not_in_shell", "Not running inside Lineform"));
    return new Promise<R>((resolve, reject) => {
      const id = send(type, payload as never);
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new LineformError("timeout", `The shell didn't answer ${type}`));
      }, timeoutMs);
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    });
  }

  transport?.listen((msg) => {
    if (msg.replyTo) {
      const p = pending.get(msg.replyTo);
      if (!p) return;
      pending.delete(msg.replyTo);
      clearTimeout(p.timer);
      const err = (msg.payload as ErrorReply | undefined)?.error;
      if (err) p.reject(new LineformError(err.code, err.message));
      else p.resolve(msg.payload);
      return;
    }
    if (msg.type === "init" && !init) {
      init = msg.payload as InitPayload;
      token = init.token;
      tokenExpiresAt = Date.parse(init.tokenExpiresAt);
      resolveReady();
      for (const [message, stack] of earlyErrors.splice(0)) report(message, stack);
      if (init.app.env === "preview") forwardConsole();
    } else if (msg.type === "theme.changed" && init) {
      const theme = (msg.payload as { theme: Theme }).theme;
      init = { ...init, theme };
      themeListeners.forEach((l) => l(theme));
    }
  });

  /** In previews, console output also goes to the shell, so the editor (or desktop app) shows it, even from a phone. */
  function forwardConsole() {
    if (typeof console === "undefined") return;
    let sent = 0;
    setInterval(() => (sent = 0), 1000);
    for (const level of ["log", "info", "warn", "error"] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        original(...args);
        if (++sent > 50) return; // a runaway loop shouldn't flood the bridge
        const text = args.map((a) => (typeof a === "string" ? a : safeStringify(a))).join(" ").slice(0, 2000);
        send("console", { level, text });
      };
    }
  }

  // Errors from before the shell's init arrives (apps often crash on first render), reported once connected.
  const earlyErrors: [string, string | undefined][] = [];

  if (transport) {
    send("hello", { sdkVersion: SDK_VERSION });
    setTimeout(() => !init && rejectReady(new LineformError("not_in_shell", "The Lineform shell didn't respond")), opts.helloTimeoutMs ?? 5000);
  } else {
    rejectReady(new LineformError("not_in_shell", "Not running inside Lineform. Open this app in Lineform, or in a preview of it."));
  }

  function requireInit(): InitPayload {
    if (!init) throw new LineformError("not_ready", "Call `await lineform.ready()` first");
    return init;
  }

  /** For calls that answer later anyway: they wait for the shell, so apps can make them as they open. */
  async function connected(): Promise<InitPayload> {
    await readyPromise;
    return requireInit();
  }

  async function authToken() {
    if (tokenExpiresAt - now() < REFRESH_MARGIN_MS) {
      refreshing ??= request<TokenRefreshReply>("token.refresh")
        .then((r) => {
          token = r.token;
          tokenExpiresAt = Date.parse(r.tokenExpiresAt);
        })
        .finally(() => {
          refreshing = null;
        });
      await refreshing;
    }
    return token;
  }

  async function api<R>(method: string, path: string, body?: unknown, retry = false): Promise<R> {
    const { apiUrl, guest } = await connected();
    if (guest && !guest.in) throw new LineformError("not_let_in", "This guest isn't in yet, so there's no data. Show your way in first (lineform.guest.enter)");
    const attempt = async () =>
      doFetch(apiUrl + path, {
        method,
        headers: { Authorization: `Bearer ${await authToken()}`, ...(body !== undefined && { "Content-Type": "application/json" }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    let res: Response;
    try {
      res = await attempt();
    } catch (e) {
      // Network blips happen on phones; only safe-to-repeat requests are retried.
      if (!retry) throw new LineformError("network", String(e));
      await new Promise((r) => setTimeout(r, 300));
      res = await attempt().catch((e2) => {
        throw new LineformError("network", String(e2));
      });
    }
    if (res.status === 204 || res.status === 202) return undefined as R;
    const json = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    if (json?.error?.code === "guest_ended") send("guest.ended");
    if (!res.ok) throw new LineformError(json?.error?.code ?? "http_error", json?.error?.message ?? `HTTP ${res.status}`, res.status);
    return json as R;
  }

  const enc = encodeURIComponent;
  const changed = (collection: string) => collectionListeners.get(collection)?.forEach((l) => l());

  // --- Live data (ADR-032) ---
  // One WebSocket per running app, opened while anything is subscribed. The hub only says which collection changed;
  // listeners refetch through the normal API. After a reconnect every listener refetches, so nothing is missed.
  let socket: WebSocket | null = null;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const changedRemotely = new Set<string>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

  // Changes arrive in bursts (a server writing several documents); refetch once per burst.
  function remoteChange(collection: string) {
    changedRemotely.add(collection);
    flushTimer ??= setTimeout(() => {
      flushTimer = null;
      const list = changedRemotely.has("*") ? [...collectionListeners.keys()] : [...changedRemotely];
      changedRemotely.clear();
      list.forEach(changed);
    }, 60);
  }

  async function connectLive() {
    if (socket || !init || (init.guest && !init.guest.in) || collectionListeners.size === 0 || hidden() || typeof WebSocket === "undefined") return;
    const url = init.apiUrl.replace(/^http/, "ws") + "/v1/live";
    let ws: WebSocket;
    try {
      ws = new WebSocket(url, ["lineform", await authToken()]);
    } catch {
      return reconnectLater();
    }
    if (socket) return ws.close(); // another call connected while the token refreshed
    socket = ws;
    let ping: ReturnType<typeof setInterval> | undefined;
    ws.onopen = () => {
      if (retries > 0) remoteChange("*"); // back after a drop: catch up
      retries = 0;
      ping = setInterval(() => ws.readyState === 1 && ws.send("ping"), 30_000);
    };
    ws.onmessage = (e) => {
      if (e.data === "pong") return;
      try {
        const m = JSON.parse(String(e.data)) as { type?: string; collection?: string };
        if (m.type !== "change" || !m.collection) return;
        if (m.collection === "*") void send("people.changed"); // the shell may have something to tell the person
        remoteChange(m.collection);
      } catch {}
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (socket === ws) socket = null;
      reconnectLater();
    };
  }

  function reconnectLater() {
    if (retryTimer || collectionListeners.size === 0 || hidden()) return;
    const delay = Math.min(30_000, 1000 * 2 ** retries++);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connectLive();
    }, delay);
  }

  function disconnectLive() {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    const ws = socket;
    socket = null;
    ws?.close();
  }

  if (typeof document !== "undefined") {
    // Phones drop sockets in the background anyway; reconnect (and catch up) when the app is back.
    document.addEventListener("visibilitychange", () => {
      if (hidden()) disconnectLive();
      else {
        retries = Math.max(retries, 1);
        void connectLive();
      }
    });
  }

  const data = {
    /** `insert("comments", { text }, { on: photo.id })`, `insert("chats", { title }, { to: [sam.id] })` */
    async insert<T extends Record<string, unknown>>(collection: string, doc: T, place?: Placement) {
      const out = await api<Doc<T>>("POST", `/v1/data/${enc(collection)}`, withOptions(doc, place));
      changed(collection);
      return out;
    },
    get<T = Record<string, unknown>>(collection: string, id: string) {
      return api<Doc<T>>("GET", `/v1/data/${enc(collection)}/${enc(id)}`, undefined, true);
    },
    /** Create or replace a document with an id you choose (e.g. one per date). */
    async set<T extends Record<string, unknown>>(collection: string, id: string, doc: T, options?: Placement & IfUnchanged & IfMissing) {
      const out = await api<Doc<T>>("PUT", `/v1/data/${enc(collection)}/${enc(id)}`, withOptions(doc, options), !options?.ifUnchanged && !options?.ifMissing); // repeated, a save that worked would look like a conflict
      changed(collection);
      return out;
    },
    /** Shallow-merge fields into a document. `{ to }` replaces who it's sent to; people it was sent to can only take themselves off. */
    async update<T = Record<string, unknown>>(collection: string, id: string, patch: Record<string, unknown>, options?: Pick<Placement, "to"> & IfUnchanged) {
      const out = await api<Doc<T>>("PATCH", `/v1/data/${enc(collection)}/${enc(id)}`, withOptions(patch, options));
      changed(collection);
      return out;
    },
    /** Add to number fields: `increment("chores", id, { times: 1 })`. Every one counts, however many people do it at once. */
    async increment<T = Record<string, unknown>>(collection: string, id: string, by: Record<string, number>) {
      const out = await api<Doc<T>>("PATCH", `/v1/data/${enc(collection)}/${enc(id)}`, { _add: by });
      changed(collection);
      return out;
    },
    async remove(collection: string, id: string) {
      await api<void>("DELETE", `/v1/data/${enc(collection)}/${enc(id)}`, undefined, true);
      changed(collection);
    },
    query<T = Record<string, unknown>>(collection: string, query: Query = {}) {
      return api<Page<T>>("POST", `/v1/data/${enc(collection)}/query`, query, true);
    },
    /**
     * Called whenever the collection changes: written by this app, someone else, another device or the app's server.
     * Refetch in the listener. Returns an unsubscribe function. `useQuery` does this for you.
     */
    onChange(collection: string, listener: () => void) {
      const set = collectionListeners.get(collection) ?? new Set();
      set.add(listener);
      collectionListeners.set(collection, set);
      readyPromise.then(connectLive, () => {});
      return () => {
        set.delete(listener);
        if (!set.size) collectionListeners.delete(collection);
        if (!collectionListeners.size) disconnectLive();
      };
    },
    /** The old name for onChange. */
    subscribe(collection: string, listener: () => void) {
      return data.onChange(collection, listener);
    },
  };

  let errorHandlersInstalled = false;
  function installErrorHandlers() {
    const target = opts.errorTarget === undefined ? (typeof window !== "undefined" ? window : null) : opts.errorTarget;
    if (!target || errorHandlersInstalled) return;
    errorHandlersInstalled = true;
    target.addEventListener("error", (e) => report((e as ErrorEvent).message, (e as ErrorEvent).error?.stack));
    target.addEventListener("unhandledrejection", (e) => {
      const reason = (e as PromiseRejectionEvent).reason;
      report(String(reason?.message ?? reason), reason?.stack);
    });
  }

  function report(message: string, stack?: string) {
    if (!init) {
      if (transport && earlyErrors.length < 20) earlyErrors.push([message, stack]);
      return;
    }
    const context = typeof location !== "undefined" ? { url: location.href, surface: init?.surface } : { surface: init?.surface };
    const payload = { message: message.slice(0, 2000), stack: stack?.slice(0, 10_000) };
    // Always tell the shell (it shows a notice); it records the error itself only if the API call failed.
    api("POST", "/v1/errors", { ...payload, context }).then(
      () => send("error.report", { ...payload, recorded: true }),
      () => send("error.report", { ...payload, recorded: false }),
    );
  }

  const reminders = {
    /** Reminders are iOS-only (local notifications scheduled by the hub). */
    get supported() {
      return init?.surface === "ios";
    },
    async set(rule: ReminderRule) {
      if (init?.surface !== "ios") return;
      await request("reminders.set", rule);
    },
    async markDone(id: string, date?: string) {
      if (init?.surface !== "ios") return;
      await request("reminders.markDone", { id, ...(date && { date }) });
    },
    async remove(id: string) {
      if (init?.surface !== "ios") return;
      await request("reminders.remove", { id });
    },
    async list(): Promise<RemindersListReply> {
      if (init?.surface !== "ios") return { supported: false, permission: "denied", reminders: [] };
      return request<RemindersListReply>("reminders.list");
    },
  };

  // Integrations (ADR-025). Hosts listed in lineform.json "connects" are just fetch()ed directly.
  const services = {
    /**
     * Call one of the app's `services` through Lineform, which adds the owner's key: `services.fetch("maps",
     * "/place/search?q=pizza")`. Returns the service's own response; Lineform's errors (missing key, rate limit) come
     * back as JSON `{ error: { code, message } }` with a 4xx status.
     */
    async fetch(name: string, path: string, init: { method?: string; headers?: Record<string, string>; body?: BodyInit } = {}) {
      const { apiUrl } = await connected();
      try {
        return await doFetch(`${apiUrl}/v1/services/${enc(name)}${path.startsWith("/") ? path : `/${path}`}`, {
          ...init,
          method: init.method ?? "GET",
          headers: { ...init.headers, Authorization: `Bearer ${await authToken()}` },
        });
      } catch (e) {
        throw new LineformError("network", String(e));
      }
    },
  };

  // The app's own backend (ADR-031): server/index.ts, running on Lineform's servers.
  const server = {
    /**
     * Call the app's server: `server.fetch("/leaderboard")`, or with `{ method: "POST", body: JSON.stringify(…) }`.
     * Lineform tells the server who's calling. Returns the server's own response; Lineform's errors (no server, the server
     * failed) come back as JSON `{ error: { code, message } }`.
     */
    async fetch(path: string, init: { method?: string; headers?: Record<string, string>; body?: BodyInit } = {}) {
      const { apiUrl, app } = await connected();
      try {
        return await doFetch(`${apiUrl}/v1/server/${enc(app.id)}${path.startsWith("/") ? path : `/${path}`}`, {
          ...init,
          method: init.method ?? "GET",
          headers: { ...init.headers, Authorization: `Bearer ${await authToken()}` },
        });
      } catch (e) {
        throw new LineformError("network", String(e));
      }
    },
  };

  const apps = {
    /** Read a collection another app exports (list that app's id in lineform.json "reads"). */
    read<T = Record<string, unknown>>(appId: string, collection: string, query: Query = {}) {
      return api<{ items: Omit<Doc<T>, "ownerId">[]; nextCursor?: string }>("POST", `/v1/exports/${enc(appId)}/${enc(collection)}/query`, query, true);
    },
  };

  /**
   * The people this person can see here (names and roles), so apps can show who did what. In "connections" apps that's their
   * connections and requests, and whoever is behind something they can see, unless "findPeople" in lineform.json says more.
   */
  const members = async () => ((await connected()).guest ? [] : (await api<{ members: Member[] }>("GET", "/v1/members", undefined, true)).members);

  // People (ADR-033): the shell's own screens, so apps never build sharing and learn only what the person chose.
  const peopleListeners = new Set<() => void>();
  const peopleChanged = () => peopleListeners.forEach((l) => l());
  const act = async <R = { ok: boolean },>(type: "people.request" | "people.accept" | "people.decline" | "people.disconnect", id: string) => {
    const r = await request<R>(type, { id }, 30_000);
    peopleChanged();
    return r;
  };
  const people = {
    /**
     * A picker over the people in this app ("Assign to…", "Send to…"). With `include: "friends"` it also lists
     * friends who aren't in the app, to invite; they can be picked once they accept. ("connections" is the old name for that, and still what the bridge says.) Resolves to [] if cancelled.
     */
    pick: async (options: { title?: string; multiple?: boolean; include?: "members" | "friends" | "connections" } = {}): Promise<PickedPerson[]> => {
      const picked = (await request<PeopleReply>("people.pick", { ...options, ...(options.include === "friends" && { include: "connections" }) }, LONG_WAIT_MS)).people;
      if (picked.length) peopleChanged();
      return picked;
    },
    /** Lineform's "Add people" screen for this app (your own title and message, if you like). Resolves to how many were invited. */
    invite: async (text?: SheetText): Promise<number> => {
      const added = (await request<InviteReply>("people.invite", text, LONG_WAIT_MS)).added;
      if (added) peopleChanged();
      return added;
    },
    /** Ask to connect with someone in this app (Lineform confirms first). Resolves to "connected", "requested" or "cancelled". */
    connect: async (id: string, text?: SheetText): Promise<ConnectReply["status"]> => {
      const status = (await request<ConnectReply>("people.connect", { id, ...text }, LONG_WAIT_MS)).status;
      if (status !== "cancelled") peopleChanged();
      return status;
    },
    /** Lineform's drop-in people screen: everyone in the app, requests to accept, Connect buttons and Add people. */
    open: async (text?: SheetText): Promise<void> => {
      const { changed } = await request<{ changed: boolean }>("people.open", text, LONG_WAIT_MS);
      if (changed) peopleChanged();
    },

    // Your own people screen: useMembers() gives everyone with `connection`; these act right away (Lineform shows a
    // short notice so nothing happens unseen) and member lists refresh.
    /** Requests to connect made in this app: to you (incoming) and from you (outgoing). `id` is the other person. */
    requests: () => api<{ incoming: { id: string; name: string; at: string }[]; outgoing: { id: string; name: string; at: string }[] }>("GET", "/v1/members/requests", undefined, true),
    /** Ask someone in the app to connect (or connect, if they'd asked you). */
    request: (id: string) => act<{ status: "connected" | "requested" }>("people.request", id).then((r) => r.status),
    accept: (id: string) => act("people.accept", id).then(() => undefined),
    decline: (id: string) => act("people.decline", id).then(() => undefined),
    /** Stop being connected in this app (in a connections app, you stop seeing each other's shared data). */
    disconnect: (id: string) => act("people.disconnect", id).then(() => undefined),
    /**
     * Lineform's screen for reporting or blocking someone, with the item it's about if there is one:
     * `lineform.people.report(post.ownerId, { collection: "posts", id: post.id })`. Reports go to whoever runs the app.
     */
    report: async (id: string, item?: { collection: string; id: string }): Promise<ReportReply> => {
      const r = await request<ReportReply>("people.report", { id, ...(item && { item }) }, LONG_WAIT_MS);
      if (r.blocked) peopleChanged();
      return r;
    },
    /** Called when people join or leave, here or anywhere (useMembers refreshes on it). */
    onChange(listener: () => void) {
      peopleListeners.add(listener);
      // Joins and leaves anywhere (another phone accepting an invite) arrive over the live connection too.
      const offLive = data.onChange("_people", listener);
      return () => {
        peopleListeners.delete(listener);
        offLive();
      };
    },
  };

  // Groups (ADR-034), for apps with "sharing": "groups", each with its own people and data. The API and bridge call
  // them spaces, their first name.
  type SpaceInfo = { id: string; name: string; role: "owner" | "admin" | "member"; people: number; current: boolean };
  const groups = {
    /** The person's groups in this app, most recently opened first. */
    list: async () => (await api<{ spaces: SpaceInfo[] }>("GET", "/v1/spaces", undefined, true)).spaces,
    /** A new group with just this person in it. Call `open` to switch to it. */
    create: (name: string) => api<{ id: string; name: string; role: "owner" }>("POST", "/v1/spaces", { name }),
    /** Reopen the app in that group (the page reloads). */
    open: async (id: string) => void (await request<{ ok: boolean }>("spaces.open", { id }, 30_000)),
  };

  // Guests (ADR-047): people who came by a link, without an account.
  const forGuests = () => {
    if (!requireInit().guest) throw new LineformError("not_a_guest", "Only for guests (lineform.guest isn't null)");
  };
  const guest = {
    /** The person's name, or null if nobody asked or they didn't say. */
    get name() {
      return requireInit().user.displayName;
    },
    get id() {
      return requireInit().user.id;
    },
    /** Whether they're in. False only in apps with "guests": { "enter": "server" }, until `enter` works. There's no data before that. */
    get in() {
      return !!requireInit().guest?.in;
    },
    /** What the app's server said about them when it let them in. They can't change it. */
    get info() {
      return requireInit().guest?.info ?? {};
    },
    /**
     * Sends what they typed to guests.enter in the app's server: `enter({ pin })`. If it lets them in, the app starts again as them.
     * If not, it throws a LineformError with the message to show.
     */
    async enter(answers: Record<string, string>): Promise<void> {
      forGuests();
      await request<{ ok: boolean }>("guest.enter", { answers }, 30_000);
    },
    /** Remembers what to call them, on this device and on what they change. */
    async setName(name: string): Promise<void> {
      forGuests();
      const saved = (await request<{ name: string }>("guest.setName", { name })).name;
      init = { ...requireInit(), user: { ...requireInit().user, displayName: saved } };
      guestListeners.forEach((l) => l());
    },
    /** They're done here: the next person on this device starts fresh. The app starts again. */
    async leave(): Promise<void> {
      forGuests();
      await request<{ ok: boolean }>("guest.leave");
    },
  };

  const geo = {
    /** Where the device is. Declare `"device": ["location"]` in lineform.json; the system may ask the person first. */
    get: () => request<LocationReply>("device.location", undefined, 60_000),
  };

  // Native feel (ADR-026). On iPhone these are the real thing; on the web the shell does its best (no haptics,
  // a styled dialog, the browser's share or copying the link).
  const haptics = {
    /** A physical tap: "light" for small things, "medium"/"heavy" for bigger ones. */
    impact: (style: HapticImpact = "light") => void send("haptics.impact", { style }),
    /** Success, warning or error feedback. */
    notification: (type: HapticNotification) => void send("haptics.notification", { type }),
    /** A tick for changing a selection (pickers, segmented controls). */
    selection: () => void send("haptics.selection"),
  };

  const LONG_WAIT_MS = 10 * 60_000; // dialogs and share sheets wait for the person
  const ui = {
    /**
     * A native dialog. Resolves with the tapped button's id, or null if dismissed.
     * `await lineform.ui.dialog({ title: "Delete?", buttons: [{ id: "cancel", label: "Cancel", style: "cancel" }, { id: "delete", label: "Delete", style: "destructive" }] })`
     */
    dialog: async (options: DialogOptions) => (await request<DialogReply>("ui.dialog", options, LONG_WAIT_MS)).buttonId,
    /** The system share sheet with text and/or a link. Resolves true if the person shared (or copied) it. */
    share: async (content: { text?: string; url?: string }) => (await request<ShareReply>("ui.share", content, LONG_WAIT_MS)).completed,
    /**
     * Opens a link outside the app (a website, Google Maps): the link's own app if the phone has it, else a browser. Call it
     * from a tap. Resolves false if it couldn't. Hubs from before this existed offer the share sheet instead.
     */
    open: async (url: string) => {
      try {
        return (await request<OpenReply>("ui.open", { url }, 1500)).opened;
      } catch (e) {
        if (e instanceof LineformError && e.code === "timeout") return ui.share({ url });
        throw e;
      }
    },
  };

  const photos = {
    /**
     * Photos from the library or the camera, as Files. On iPhone it's the native picker (photos come resized, longest
     * side `maxDimension`, default 2048 px, as JPEG); on the web, the browser's file picker. Call it from a tap.
     * Resolves to [] if cancelled.
     */
    pick(options: { camera?: boolean; multiple?: boolean; maxDimension?: number } = {}): Promise<File[]> {
      if (init?.surface === "ios") {
        return request<PhotosReply>("photos.pick", { source: options.camera ? "camera" : "library", multiple: options.multiple, maxDimension: options.maxDimension }, LONG_WAIT_MS).then(
          (r) => r.photos.map((p) => new File([Uint8Array.from(atob(p.base64), (ch) => ch.charCodeAt(0))], p.name, { type: p.type })),
        );
      }
      // Web: a file input, clicked synchronously so the tap still counts as the person's action.
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.multiple = !!options.multiple;
        if (options.camera) input.setAttribute("capture", "environment");
        input.addEventListener("change", () => resolve([...(input.files ?? [])]));
        input.addEventListener("cancel", () => resolve([]));
        input.click();
      });
    },
  };

  // Installed right away rather than after init, so first-render crashes are caught too.
  installErrorHandlers();

  return {
    /** Resolves once the shell has sent `init`. Rejects outside Lineform. */
    ready: () => readyPromise,
    get isReady() {
      return init !== null;
    },
    get user() {
      return requireInit().user;
    },
    get app() {
      return requireInit().app;
    },
    get surface() {
      return requireInit().surface;
    },
    /** The group this session is in (apps with "sharing": "groups"), else null. */
    get group() {
      return requireInit().space ?? null;
    },
    /** The old name for `group`. */
    get space() {
      return requireInit().space ?? null;
    },
    get theme() {
      return requireInit().theme;
    },
    get safeArea() {
      return requireInit().safeArea;
    },
    /** The guest using the app, or null for someone with an account. `lineform.app.role` is "guest" for them too. */
    get guest() {
      return requireInit().guest ? guest : null;
    },
    /** Called when the guest says their name (useGuest does this for you). */
    onGuestChange(listener: () => void) {
      guestListeners.add(listener);
      return () => {
        guestListeners.delete(listener);
      };
    },
    onThemeChange(listener: (theme: Theme) => void) {
      themeListeners.add(listener);
      return () => {
        themeListeners.delete(listener);
      };
    },
    data,
    reminders,
    services,
    server,
    apps,
    location: geo,
    members,
    people,
    groups,
    /** The old name for `groups`. */
    spaces: groups,
    haptics,
    ui,
    photos,
    shell: {
      home: () => void send("shell.home"),
      setTitle: (title: string) => void send("shell.setTitle", { title: title.slice(0, 80) }),
    },
    /** Report an error yourself (uncaught errors are reported automatically). */
    reportError: (error: unknown) => {
      const e = error instanceof Error ? error : new Error(String(error));
      report(e.message, e.stack);
    },
  };
}

export type Lineform = ReturnType<typeof createLineform>;

function safeStringify(value: unknown) {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
