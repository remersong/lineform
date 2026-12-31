import type { InitPayload, Msg } from "@lineform/bridge";
import { describe, expect, it, vi } from "vitest";
import { createLineform, LineformError } from "../src/client";
import type { Transport } from "../src/transport";

const INIT: InitPayload = {
  token: "tok-1",
  tokenExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  apiUrl: "https://api.test",
  user: { id: "u1", displayName: "Rob", email: "rob@example.com" },
  app: { id: "a1", name: "Meds", role: "owner", env: "prod", deploymentNumber: 3 },
  surface: "ios",
  theme: "light",
  safeArea: { top: 47, right: 0, bottom: 34, left: 0 },
  locale: "en-US",
};

/** A fake shell: answers hello with init and token.refresh with a new token. */
function fakeShell(init: Partial<InitPayload> = {}, opts: { silent?: boolean } = {}) {
  const sent: Msg[] = [];
  let deliver: (m: Msg) => void = () => {};
  let refreshes = 0;
  const transport: Transport = {
    send(msg) {
      sent.push(msg);
      if (opts.silent) return;
      if (msg.type === "hello") queueMicrotask(() => deliver({ v: 1, id: "s1", type: "init", payload: { ...INIT, ...init } }));
      if (msg.type === "token.refresh") {
        refreshes++;
        const payload = { token: `tok-${refreshes + 1}`, tokenExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
        queueMicrotask(() => deliver({ v: 1, id: `r${refreshes}`, type: "reply", replyTo: msg.id, payload }));
      }
      if (msg.type === "reminders.list") {
        queueMicrotask(() =>
          deliver({ v: 1, id: "rl", type: "reply", replyTo: msg.id, payload: { supported: true, permission: "granted", reminders: [] } }),
        );
      }
    },
    listen(handler) {
      deliver = handler;
    },
  };
  return { transport, sent, deliver: (m: Msg) => deliver(m), refreshCount: () => refreshes };
}

function fakeFetch(responses: Record<string, unknown> = {}) {
  const calls: { url: string; method: string; auth: string | null; body: unknown }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), method: init?.method ?? "GET", auth: headers.get("Authorization"), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const key = `${init?.method} ${new URL(String(url)).pathname}`;
    const body = responses[key];
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body ?? { ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

describe("handshake", () => {
  it("says hello, then exposes the init context", async () => {
    const shell = fakeShell();
    const lineform = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    expect(shell.sent[0]).toMatchObject({ v: 1, type: "hello", payload: { sdkVersion: "0.1.0" } });
    await lineform.ready();
    expect(lineform.user.displayName).toBe("Rob");
    expect(lineform.app).toMatchObject({ name: "Meds", env: "prod" });
    expect(lineform.surface).toBe("ios");
  });

  it("sends conditions and increments, and never repeats them by itself", async () => {
    let calls: unknown[] = [];
    const fn = (async (_url: unknown, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      throw new Error("offline");
    }) as typeof fetch;
    const { data } = createLineform({ transport: fakeShell().transport, fetch: fn, errorTarget: null });
    await expect(data.set("done", "dishes", { a: 1 }, { ifMissing: true })).rejects.toMatchObject({ code: "network" });
    await expect(data.update("chores", "dishes", { by: "u1" }, { ifUnchanged: "2026-12-26T00:00:00.000Z" })).rejects.toMatchObject({ code: "network" });
    await expect(data.increment("chores", "dishes", { times: 1 })).rejects.toMatchObject({ code: "network" });
    expect(calls).toEqual([{ a: 1, _ifMissing: true }, { by: "u1", _ifUnchanged: "2026-12-26T00:00:00.000Z" }, { _add: { times: 1 } }]);
    calls = [];
    await expect(data.set("done", "dishes", { a: 1 })).rejects.toMatchObject({ code: "network" });
    expect(calls.length).toBe(2); // a plain save is safe to repeat
  });

  it("lets an app call its data, server and services before the shell has answered", async () => {
    const f = fakeFetch();
    const lineform = createLineform({ transport: fakeShell().transport, fetch: f.fn, errorTarget: null });
    expect(lineform.isReady).toBe(false);
    await Promise.all([lineform.data.insert("chores", { name: "Dishes" }), lineform.server.fetch("/tally"), lineform.services.fetch("maps", "/x")]);
    expect(f.calls.map((c) => c.auth)).toEqual(Array(3).fill("Bearer tok-1"));
    const outside = createLineform({ transport: null, errorTarget: null });
    await expect(outside.server.fetch("/tally")).rejects.toMatchObject({ code: "not_in_shell" });
  });

  it("rejects ready() outside Lineform and when the shell never answers", async () => {
    await expect(createLineform({ transport: null, errorTarget: null }).ready()).rejects.toMatchObject({ code: "not_in_shell" });
    const silent = createLineform({ transport: fakeShell({}, { silent: true }).transport, errorTarget: null, helloTimeoutMs: 10 });
    await expect(silent.ready()).rejects.toBeInstanceOf(LineformError);
  });

  it("throws a helpful error when used before ready", () => {
    const lineform = createLineform({ transport: fakeShell({}, { silent: true }).transport, errorTarget: null, helloTimeoutMs: 10 });
    expect(() => lineform.user).toThrow(/ready/);
  });

  it("follows theme changes", async () => {
    const shell = fakeShell();
    const lineform = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    await lineform.ready();
    const seen: string[] = [];
    lineform.onThemeChange((t) => seen.push(t));
    shell.deliver({ v: 1, id: "t", type: "theme.changed", payload: { theme: "dark" } });
    expect(seen).toEqual(["dark"]);
    expect(lineform.theme).toBe("dark");
  });
});

describe("data", () => {
  it("calls the API with the app token", async () => {
    const shell = fakeShell();
    const f = fakeFetch({ "POST /v1/data/doses": { id: "d1", takenAt: "x" } });
    const lineform = createLineform({ transport: shell.transport, fetch: f.fn, errorTarget: null });
    await lineform.ready();
    const doc = await lineform.data.insert("doses", { takenAt: "x" });
    expect(doc.id).toBe("d1");
    expect(f.calls[0]).toMatchObject({ url: "https://api.test/v1/data/doses", method: "POST", auth: "Bearer tok-1", body: { takenAt: "x" } });
    await lineform.data.set("doses", "2026-12-24", { takenAt: "y" });
    expect(f.calls[1]).toMatchObject({ url: "https://api.test/v1/data/doses/2026-12-24", method: "PUT" });
    await lineform.data.query("doses", { orderBy: "-createdAt", limit: 7 });
    expect(f.calls[2]).toMatchObject({ url: "https://api.test/v1/data/doses/query", method: "POST", body: { orderBy: "-createdAt", limit: 7 } });
  });

  it("refreshes the token through the shell when it's about to expire", async () => {
    const shell = fakeShell({ tokenExpiresAt: new Date(Date.now() + 30_000).toISOString() });
    const f = fakeFetch();
    const lineform = createLineform({ transport: shell.transport, fetch: f.fn, errorTarget: null });
    await lineform.ready();
    await Promise.all([lineform.data.get("doses", "a"), lineform.data.get("doses", "b")]);
    expect(shell.refreshCount()).toBe(1); // concurrent calls share one refresh
    expect(f.calls.map((c) => c.auth)).toEqual(["Bearer tok-2", "Bearer tok-2"]);
  });

  it("turns API errors into LineformErrors with the server's code", async () => {
    const shell = fakeShell();
    const f = fakeFetch({
      "POST /v1/data/nope": new Response(JSON.stringify({ error: { code: "unknown_collection", message: "Collection \"nope\" is not declared" } }), { status: 400 }),
    });
    const lineform = createLineform({ transport: shell.transport, fetch: f.fn, errorTarget: null });
    await lineform.ready();
    await expect(lineform.data.insert("nope", {})).rejects.toMatchObject({ code: "unknown_collection", status: 400 });
  });

  it("retries safe requests once after a network error, but not inserts", async () => {
    const shell = fakeShell();
    let failures = 1;
    const fetchFn = (async () => {
      if (failures-- > 0) throw new TypeError("Load failed");
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const lineform = createLineform({ transport: shell.transport, fetch: fetchFn, errorTarget: null });
    await lineform.ready();
    await expect(lineform.data.query("doses")).resolves.toEqual({ items: [] });
    failures = 1;
    await expect(lineform.data.insert("doses", {})).rejects.toMatchObject({ code: "network" });
  });

  it("notifies subscribers after writes", async () => {
    const shell = fakeShell();
    const lineform = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    await lineform.ready();
    const hits: string[] = [];
    const off = lineform.data.subscribe("doses", () => hits.push("doses"));
    lineform.data.subscribe("other", () => hits.push("other"));
    await lineform.data.insert("doses", {});
    await lineform.data.remove("doses", "x");
    off();
    await lineform.data.insert("doses", {});
    expect(hits).toEqual(["doses", "doses"]);
  });
});

describe("reminders and errors", () => {
  it("catches errors thrown before the shell answers and reports them once connected", async () => {
    const shell = fakeShell();
    const f = fakeFetch();
    const target = new EventTarget();
    const lineform = createLineform({ transport: shell.transport, fetch: f.fn, errorTarget: target as unknown as Window });
    const event = Object.assign(new Event("error"), { message: "crashed on first render", error: new Error("x") });
    target.dispatchEvent(event); // before init has arrived
    await lineform.ready();
    await new Promise((r) => setTimeout(r, 0));
    expect(f.calls.find((c) => c.url.endsWith("/v1/errors"))?.body).toMatchObject({ message: "crashed on first render" });
  });

  it("are no-ops on web and go through the bridge on iOS", async () => {
    const web = createLineform({ transport: fakeShell({ surface: "web" }).transport, fetch: fakeFetch().fn, errorTarget: null });
    await web.ready();
    expect(web.reminders.supported).toBe(false);
    expect(await web.reminders.list()).toMatchObject({ supported: false });

    const shell = fakeShell();
    const ios = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    await ios.ready();
    expect(ios.reminders.supported).toBe(true);
    expect((await ios.reminders.list()).permission).toBe("granted");
  });

  it("reports uncaught errors to /v1/errors", async () => {
    const shell = fakeShell();
    const f = fakeFetch();
    const target = new EventTarget();
    const lineform = createLineform({ transport: shell.transport, fetch: f.fn, errorTarget: target as unknown as Window });
    await lineform.ready();
    const event = new Event("error") as Event & { message: string; error: Error };
    Object.assign(event, { message: "boom", error: new Error("boom") });
    target.dispatchEvent(event);
    await new Promise((r) => setTimeout(r, 0));
    expect(f.calls.at(-1)).toMatchObject({ url: "https://api.test/v1/errors", method: "POST", body: { message: "boom" } });
    expect(shell.sent.at(-1)).toMatchObject({ type: "error.report", payload: { message: "boom", recorded: true } });
  });
});

describe("integrations", () => {
  it("calls services through Lineform with the app token, returning the service's response", async () => {
    const shell = fakeShell();
    const fetch = fakeFetch({ "GET /v1/services/maps/place/search": new Response("[1,2]", { status: 200 }) });
    const lineform = createLineform({ transport: shell.transport, fetch: fetch.fn, errorTarget: null });
    await lineform.ready();
    const res = await lineform.services.fetch("maps", "/place/search?q=pizza");
    expect(await res.json()).toEqual([1, 2]);
    expect(fetch.calls[0]).toMatchObject({ url: "https://api.test/v1/services/maps/place/search?q=pizza", method: "GET", auth: "Bearer tok-1" });
  });

  it("sends what an item is on, and who it's sent to, apart from its own fields", async () => {
    const shell = fakeShell();
    const fetch = fakeFetch({ "POST /v1/data/comments": { id: "c1" }, "PATCH /v1/data/chats/c2": { id: "c2" } });
    const lineform = createLineform({ transport: shell.transport, fetch: fetch.fn, errorTarget: null });
    await lineform.ready();
    await lineform.data.insert("comments", { text: "Nice" }, { on: "p1" });
    await lineform.data.update("chats", "c2", {}, { to: ["sam"] });
    expect(fetch.calls.map((c) => c.body)).toEqual([{ text: "Nice", _on: "p1" }, { _to: ["sam"] }]);
  });

  it("reads another app's exported collection", async () => {
    const shell = fakeShell();
    const fetch = fakeFetch({ "POST /v1/exports/app-2/events/query": { items: [{ id: "e1", title: "Rooftop" }] } });
    const lineform = createLineform({ transport: shell.transport, fetch: fetch.fn, errorTarget: null });
    await lineform.ready();
    const page = await lineform.apps.read<{ title: string }>("app-2", "events", { limit: 5 });
    expect(page.items[0]!.title).toBe("Rooftop");
    expect(fetch.calls[0]!.body).toEqual({ limit: 5 });
  });

  it("asks the shell for the location and surfaces refusals", async () => {
    const shell = fakeShell();
    const lineform = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    await lineform.ready();
    const first = lineform.location.get();
    const ask = shell.sent.find((m) => m.type === "device.location")!;
    shell.deliver({ v: 1, id: "l1", type: "reply", replyTo: ask.id, payload: { latitude: 30.27, longitude: -97.74, accuracy: 20 } });
    expect(await first).toEqual({ latitude: 30.27, longitude: -97.74, accuracy: 20 });

    const second = lineform.location.get();
    const ask2 = shell.sent.filter((m) => m.type === "device.location")[1]!;
    shell.deliver({ v: 1, id: "l2", type: "reply", replyTo: ask2.id, payload: { error: { code: "not_declared", message: "declare it" } } });
    await expect(second).rejects.toMatchObject({ code: "not_declared" });
  });
});

describe("native feel", () => {
  it("sends haptics without waiting for a reply", async () => {
    const shell = fakeShell();
    const lineform = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    await lineform.ready();
    lineform.haptics.impact("medium");
    lineform.haptics.notification("success");
    lineform.haptics.selection();
    expect(shell.sent.slice(-3).map((m) => [m.type, m.payload])).toEqual([
      ["haptics.impact", { style: "medium" }],
      ["haptics.notification", { type: "success" }],
      ["haptics.selection", undefined],
    ]);
  });

  it("resolves a dialog with the tapped button, and share with whether it completed", async () => {
    const shell = fakeShell();
    const lineform = createLineform({ transport: shell.transport, fetch: fakeFetch().fn, errorTarget: null });
    await lineform.ready();
    const choice = lineform.ui.dialog({ title: "Delete?", buttons: [{ id: "cancel", label: "Cancel", style: "cancel" }, { id: "delete", label: "Delete", style: "destructive" }] });
    const ask = shell.sent.find((m) => m.type === "ui.dialog")!;
    shell.deliver({ v: 1, id: "d1", type: "reply", replyTo: ask.id, payload: { buttonId: "delete" } });
    expect(await choice).toBe("delete");

    const shared = lineform.ui.share({ url: "https://example.com" });
    const share = shell.sent.find((m) => m.type === "ui.share")!;
    shell.deliver({ v: 1, id: "s1", type: "reply", replyTo: share.id, payload: { completed: false } });
    expect(await shared).toBe(false);

    const opening = lineform.ui.open("https://example.com/menu");
    const open = shell.sent.find((m) => m.type === "ui.open")!;
    expect(open.payload).toEqual({ url: "https://example.com/menu" });
    shell.deliver({ v: 1, id: "o1", type: "reply", replyTo: open.id, payload: { opened: true } });
    expect(await opening).toBe(true);
  });
});

describe("guests", () => {
  const inside = { token: "t", app: { ...INIT.app, role: "guest" as const }, user: { id: "gst_1", displayName: null, email: "" }, guest: { in: true, info: { house: "Beach" } } };
  const answer = (shell: ReturnType<typeof fakeShell>, type: string, payload: unknown) =>
    vi.waitFor(() => {
      const msg = shell.sent.find((m) => m.type === type);
      if (!msg) throw new Error(`no ${type} yet`);
      shell.deliver({ v: 1, id: `${type}-reply`, type: "reply", replyTo: msg.id, payload } as Msg);
    });

  it("lineform.guest is null for someone with an account", async () => {
    const lf = createLineform({ transport: fakeShell().transport, fetch: fakeFetch().fn });
    await lf.ready();
    expect(lf.guest).toBeNull();
  });

  it("knows who they are, remembers a name, and never asks for the list of people", async () => {
    const shell = fakeShell(inside);
    const { fn, calls } = fakeFetch();
    const lf = createLineform({ transport: shell.transport, fetch: fn });
    await lf.ready();
    expect([lf.app.role, lf.guest!.in, lf.guest!.name, lf.guest!.info]).toEqual(["guest", true, null, { house: "Beach" }]);
    const heard = vi.fn();
    lf.onGuestChange(heard);
    await Promise.all([lf.guest!.setName("Ana"), answer(shell, "guest.setName", { name: "Ana" })]);
    expect([lf.guest!.name, heard.mock.calls.length]).toEqual(["Ana", 1]);
    expect(await lf.members()).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("asks for no data before they're in", async () => {
    const shell = fakeShell({ ...inside, guest: { in: false, info: {} } });
    const { fn, calls } = fakeFetch();
    const lf = createLineform({ transport: shell.transport, fetch: fn });
    await lf.ready();
    await expect(lf.data.query("items")).rejects.toMatchObject({ code: "not_let_in" });
    expect(calls).toEqual([]);
    await Promise.all([lf.guest!.enter({ pin: "482913" }), answer(shell, "guest.enter", { ok: true })]);
    expect(shell.sent.find((m) => m.type === "guest.enter")).toMatchObject({ payload: { answers: { pin: "482913" } } });
  });

  it("tells the shell when their visit is over", async () => {
    const shell = fakeShell(inside);
    const ended = () => new Response(JSON.stringify({ error: { code: "guest_ended", message: "Your visit ended" } }), { status: 401 });
    const lf = createLineform({ transport: shell.transport, fetch: vi.fn(async () => ended()) as unknown as typeof fetch });
    await lf.ready();
    await expect(lf.data.query("items")).rejects.toMatchObject({ code: "guest_ended" });
    expect(shell.sent.some((m) => m.type === "guest.ended")).toBe(true);
  });
});
