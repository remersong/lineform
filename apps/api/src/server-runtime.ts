// App backends (ADR-031, docs/backends.md): an app's server code runs in its own isolate, loaded with the Worker Loader.
// It gets no bindings except the Lineform object below, whose app, env and caller are fixed by the API for each call
// (never chosen by the code), and every outbound fetch comes back through Outbound, which allows only the
// app's declared hosts.
import type { Manifest } from "@lineform/contracts";
import { RpcTarget, WorkerEntrypoint } from "cloudflare:workers";
import { z } from "zod";
import { groupMembers, introduce, appSharing, connect } from "./connections";
import { blockedWith } from "./blocks";
import { serverData } from "./data";
import { answerJoinRequest, createInvite, joinRequests } from "./invites";
import { notifyChange, notifyPeople } from "./live";
import { addToSpace, createSpace, spacesOf } from "./spaces";
import { ApiError } from "./errors";
import { NAMELESS, SHARES_NAME } from "./person";
import { assertClean } from "./words";
import { applyServiceKey, serverSecret, serviceTarget } from "./integrations";
import type { Env } from "./env";

const MAX_LINES = 100;
const MAX_LINE = 2000;

/** Fixed per call by the API: the app and env the server code acts for, and its version's lineform.json. `user`: who called (requests from
 * the app); `caller`: the same, or the guest who did; `origin`: the site, for invite links. */
export type ServerScope = { appId: string; env: "prod" | "preview"; manifest: Manifest | null; space?: string; user?: string; caller?: string; origin?: string };

/**
 * A condition that wasn't met (ifUnchanged, ifMissing). An error keeps only its message on the way to the app's isolate, so these go as
 * data, and @lineform/server throws them there as Conflict. Items never have fields starting with "_".
 */
const conflicts = <T>(write: Promise<T>) =>
  write.catch((e: unknown) => {
    if (e instanceof ApiError && (e.code === "changed" || e.code === "exists")) return { _conflict: e.code, message: e.message };
    throw e;
  });

/** The server code's only way into Lineform. Each method is an RPC back into the API, scoped by `ctx.props`. */
export class LineformBinding extends RpcTarget {
  private ctx: { props: ServerScope; waitUntil(p: Promise<unknown>): void };
  constructor(
    private env: Env,
    ctx: { waitUntil(p: Promise<unknown>): void },
    props: ServerScope,
  ) {
    super();
    this.ctx = { props, waitUntil: (p) => ctx.waitUntil(p) };
  }

  whoami() {
    return { appId: this.ctx.props.appId, env: this.ctx.props.env, space: this.ctx.props.space ?? null };
  }

  private async data() {
    const { appId, env, manifest, space, caller } = this.ctx.props;
    if (!manifest) throw new Error("This version has no lineform.json");
    const row = await this.env.DB.prepare("select owner_id from apps where id = ?").bind(appId).first<{ owner_id: string }>();
    if (!row) throw new Error("This app was deleted");
    const onChange = (collection: string) => this.ctx.waitUntil(notifyChange(this.env, appId, env, collection, space));
    return serverData(this.env.DB, { app: appId, env, space, caller, manifest, owner: row.owner_id, onChange });
  }

  /** The same, inside one group: for webhooks and jobs, where nobody's group comes with the call. */
  async inSpace(spaceId: string) {
    await this.appSpace(spaceId);
    return new LineformBinding(this.env, this.ctx, { ...this.ctx.props, space: spaceId });
  }

  async secret(name: string) {
    if (!this.ctx.props.manifest?.secrets?.includes(name)) throw new ApiError(400, "invalid_request", `Add "${name}" to "secrets" in lineform.json`);
    const value = await serverSecret(this.env, this.ctx.props.appId, name);
    if (value === null) throw new ApiError(409, "missing_secret", `The app's owner hasn't set the secret "${name}" yet`);
    return value;
  }

  /** `person`: only what they may see (ctx.data.as). Without it, everything in the app or the caller's group. */
  async get(collection: string, id: string, person?: string) {
    return (await this.data()).get(collection, id, person);
  }
  async query(collection: string, query?: unknown, person?: string) {
    return (await this.data()).query(collection, query, person);
  }
  async count(collection: string, where?: unknown, person?: string) {
    return (await this.data()).count(collection, where, person);
  }
  async aggregate(collection: string, options?: unknown, person?: string) {
    return (await this.data()).aggregate(collection, options, person);
  }
  async insert(collection: string, doc: unknown, options?: object) {
    return conflicts((await this.data()).insert(collection, doc, options));
  }
  async set(collection: string, id: string, doc: unknown, options?: object) {
    return conflicts((await this.data()).set(collection, id, doc, options));
  }
  async update(collection: string, id: string, patch: unknown, options?: object) {
    return conflicts((await this.data()).update(collection, id, patch, options));
  }
  async increment(collection: string, id: string, by: unknown) {
    return (await this.data()).increment(collection, id, by);
  }
  async batch(writes: unknown) {
    return conflicts((await this.data()).batch(writes));
  }
  async remove(collection: string, id: string) {
    return (await this.data()).remove(collection, id);
  }

  // --- People, spaces and invites (ADR-033): the same building blocks the platform uses, so an app's own sharing rules
  // (join with a code, ask to join, a space per project) take a few lines. The server acts for the app, but people only
  // ever join through invites they accept: it can move people who are already in the app, not add strangers.

  private async member(accountId: string) {
    const m = await this.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(this.ctx.props.appId, accountId).first<{ role: string }>();
    if (!m) throw new ApiError(400, "invalid_request", "That person isn't in this app");
  }
  private async appSpace(spaceId: string) {
    const s = await this.env.DB.prepare("select id from spaces where id = ? and app_id = ?").bind(spaceId, this.ctx.props.appId).first();
    if (!s) throw new ApiError(404, "not_found", "No such group in this app");
  }
  private async owner() {
    // The person with the owner role (an org-owned app's owner_id is the org).
    return (await this.env.DB.prepare("select account_id from app_members where app_id = ? and role = 'owner'").bind(this.ctx.props.appId).first<{ account_id: string }>())!.account_id;
  }

  /** People in the caller's space ("spaces" apps), else in the app. */
  async members(spaceId?: string) {
    const space = spaceId ?? this.ctx.props.space;
    if (space) await this.appSpace(space);
    const { results } = await this.env.DB.prepare(
      space
        ? `select m.account_id as id, a.display_name, a.email, m.role, ${SHARES_NAME("?2", "m.account_id")} as shares from space_members m join accounts a on a.id = m.account_id where m.space_id = ?1 order by m.added_at`
        : `select m.account_id as id, a.display_name, a.email, m.role, ${SHARES_NAME("?2", "m.account_id")} as shares from app_members m join accounts a on a.id = m.account_id where m.app_id = ?1 order by m.added_at`,
    )
      .bind(space ?? this.ctx.props.appId, this.ctx.props.appId)
      .all<{ id: string; display_name: string | null; email: string; role: string; shares: number }>();
    return results.map((r) => ({ id: r.id, name: r.shares ? r.display_name?.trim() || r.email.split("@")[0]! : NAMELESS, role: r.role }));
  }

  /** Every space in the app, or one person's. */
  async spacesList(accountId?: string) {
    if (accountId) return spacesOf(this.env.DB, this.ctx.props.appId, accountId);
    const { results } = await this.env.DB.prepare(
      "select s.id, s.name, (select count(*) from space_members m where m.space_id = s.id) as people from spaces s where s.app_id = ? order by s.created_at",
    )
      .bind(this.ctx.props.appId)
      .all<{ id: string; name: string; people: number }>();
    return results;
  }
  async spacesCreate(name: string, ownerId?: string) {
    if ((await appSharing(this.env.DB, this.ctx.props.appId)).groups !== "spaces") throw new ApiError(403, "forbidden", 'Groups need "sharing": "groups" in lineform.json');
    const owner = ownerId ?? this.ctx.props.user ?? (await this.owner());
    await this.member(owner);
    const clean = String(name).trim().slice(0, 60);
    if (!clean) throw new ApiError(400, "invalid_request", "A group needs a name");
    assertClean(clean);
    const space = await createSpace(this.env.DB, this.ctx.props.appId, owner, clean);
    return { id: space.id, name: space.name };
  }
  async spacesAdd(spaceId: string, accountId: string, role: "owner" | "admin" | "member" = "member") {
    await this.appSpace(spaceId);
    await this.member(accountId);
    if (!["owner", "admin", "member"].includes(role)) throw new ApiError(400, "invalid_request", "role: owner, admin or member");
    await addToSpace(this.env.DB, this.ctx.props.appId, spaceId, accountId, role);
    await this.env.DB.prepare("update space_members set role = ? where space_id = ? and account_id = ?").bind(role, spaceId, accountId).run();
    this.ctx.waitUntil(notifyPeople(this.env, this.ctx.props.appId, spaceId));
  }
  async spacesRemove(spaceId: string, accountId: string) {
    await this.appSpace(spaceId);
    await this.env.DB.prepare("delete from space_members where space_id = ? and account_id = ?").bind(spaceId, accountId).run();
    this.ctx.waitUntil(notifyPeople(this.env, this.ctx.props.appId, spaceId));
  }
  async spacesRename(spaceId: string, name: string) {
    await this.appSpace(spaceId);
    const clean = String(name).trim().slice(0, 60);
    if (!clean) throw new ApiError(400, "invalid_request", "A group needs a name");
    assertClean(clean);
    await this.env.DB.prepare("update spaces set name = ? where id = ?").bind(clean, spaceId).run();
  }

  /** An invite link (and code) with the app's own rules. It's from the caller, else the app's owner. */
  async invitesCreate(o: { spaceId?: string | null; role?: "admin" | "member"; expiresInDays?: number; maxUses?: number; code?: boolean; needsApproval?: boolean; connectUs?: boolean; connect?: "everyone" | "sharer"; from?: string } = {}) {
    const spaceId = o.spaceId === undefined ? this.ctx.props.space : o.spaceId;
    if (spaceId) await this.appSpace(spaceId);
    const from = o.from ?? this.ctx.props.user ?? (await this.owner());
    await this.member(from);
    const days = Math.min(30, Math.max(1, Math.floor(o.expiresInDays ?? 7)));
    const uses = o.maxUses === undefined ? null : Math.min(1000, Math.max(1, Math.floor(o.maxUses)));
    return createInvite(this.env.DB, this.ctx.props.origin ?? "", {
      appId: this.ctx.props.appId,
      createdBy: from,
      role: o.role === "admin" ? "admin" : "member",
      spaceId: spaceId ?? null,
      expiresInDays: days,
      maxUses: uses,
      code: !!o.code,
      needsApproval: !!o.needsApproval,
      connectUs: o.connectUs,
      connect: o.connect === "sharer" || o.connect === "everyone" ? o.connect : null,
    });
  }
  /** Requests to join (invites with approval): all of them, or one space's. */
  async invitesRequests(spaceId?: string | null) {
    return joinRequests(this.env.DB, this.ctx.props.appId, spaceId);
  }
  async invitesAnswer(requestId: string, approve: boolean) {
    return answerJoinRequest(this.env, this.ctx, this.ctx.props.appId, requestId, !!approve);
  }

  /** Who someone is connected with in this app (whose data they see in a connections app). */
  async peopleConnections(accountId: string) {
    const { results } = await this.env.DB.prepare("select case when a = ? then b else a end as id from app_connections where app_id = ? and (a = ? or b = ?)")
      .bind(accountId, this.ctx.props.appId, accountId, accountId)
      .all<{ id: string }>();
    return results.map((r) => r.id);
  }

  /** Who has a block between them and this person, whichever of them made it: for apps with rules of their own. */
  async peopleBlocked(accountId: string) {
    await this.member(accountId);
    const blocked = await blockedWith(this.env.DB, accountId);
    return (await groupMembers(this.env.DB, this.ctx.props.appId)).filter((id) => blocked.has(id));
  }

  /** Ends a guest's visit on every device: by the id the app's `enter` gave, or Lineform's (`ctx.guest.id`). In a group, only visits to that group. */
  async guestsSignOut(id: string) {
    const { appId, env, space } = this.ctx.props;
    await this.env.DB.prepare(
      `delete from guest_sessions where guest_id in (select id from app_guests where app_id = ?1 and env = ?2 and (key = ?3 or id = ?3))
         and (?4 is null or link_id in (select id from guest_links where app_id = ?1 and space_id = ?4))`,
    )
      .bind(appId, env, String(id), space ?? null)
      .run();
  }

  /** Connects two people in the app (unless either removed or blocked the other before). Lineform tells them both. */
  async peopleConnect(a: string, b: string) {
    await this.member(a);
    await this.member(b);
    if (await connect(this.env.DB, a, b, this.ctx.props.appId)) await introduce(this.env.DB, this.ctx.props.appId, a, b);
    this.ctx.waitUntil(notifyPeople(this.env, this.ctx.props.appId, this.ctx.props.space));
  }
}

/** Matches a host against lineform.json `connects` (exact, or `*.example.com` for subdomains). */
export function hostAllowed(host: string, connects: readonly string[]) {
  return connects.some((c) => (c.startsWith("*.") ? host.endsWith(c.slice(1)) && host.length > c.length - 1 : host === c));
}

type OutboundProps = { appId: string; connects: string[]; services: NonNullable<Manifest["services"]> };

/**
 * Every fetch() the server code makes arrives here. A declared service's URL gets the owner's key added (as the
 * app-side proxy does, ADR-025); declared hosts go through as they are; everything else is refused.
 */
export class Outbound extends WorkerEntrypoint<Env, OutboundProps> {
  override async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.protocol === "https:") {
      for (const [name, service] of Object.entries(this.ctx.props.services)) {
        const target = serviceTarget(service.url, url.pathname.slice(new URL(service.url).pathname.replace(/\/$/, "").length), url.search);
        if (!target || target.origin !== url.origin || target.pathname !== url.pathname) continue;
        const headers = new Headers(request.headers);
        try {
          await applyServiceKey(this.env, this.ctx.props.appId, name, service, target, headers);
        } catch (e) {
          if (e instanceof ApiError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
          throw e;
        }
        return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: "manual" }));
      }
    }
    if (url.protocol !== "https:" || !hostAllowed(url.hostname, this.ctx.props.connects)) {
      return new Response(`${url.hostname} isn't in this app's "connects" or "services" in lineform.json`, { status: 403 });
    }
    return fetch(request);
  }
}

type Exports = {
  Outbound: (opts: { props: OutboundProps }) => Fetcher;
};

/**
 * What the isolate runs: hands the app's code the Lineform object that came with this call, and returns what it printed. Isolates are
 * shared by everyone using a version, at the same time, so nothing about a caller may be part of one, and AsyncLocalStorage keeps
 * each call's lines apart.
 */
const ENTRY = `import { AsyncLocalStorage } from "node:async_hooks";
import { WorkerEntrypoint } from "cloudflare:workers";
import app from "./server.js";
const calls = new AsyncLocalStorage();
const show = (v) => {
  if (typeof v === "string") return v;
  if (v instanceof Error) return v.stack ?? v.message;
  try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
};
for (const level of ["debug", "log", "info", "warn", "error"]) {
  console[level] = (...args) => {
    const lines = calls.getStore();
    if (lines && lines.length < ${MAX_LINES}) lines.push({ level: level === "debug" ? "log" : level, text: args.map(show).join(" ").slice(0, ${MAX_LINE}), at: Date.now() });
  };
}
export default class extends WorkerEntrypoint {
  run(request, lineform) {
    const lines = [];
    return calls.run(lines, async () => {
      try {
        return { response: await app.fetch(request, { LINEFORM: lineform }, this.ctx), lines };
      } catch (e) {
        return { error: { message: String(e?.message ?? e).slice(0, 500), stack: String(e?.stack ?? "").slice(0, 5000) }, lines };
      }
    });
  }
}`;
const LINES = z.array(z.object({ level: z.enum(["log", "info", "warn", "error"]), text: z.string().max(MAX_LINE), at: z.number() })).max(MAX_LINES);
export type LogLine = z.infer<typeof LINES>[number];

export type ServerCode = { id: string; code: string; manifest: Manifest | null };
export type ServerResult = { response?: Response; error?: { message: string; stack: string }; lines: LogLine[] };

/**
 * Runs a request through an app's server code. The runtime keeps isolates by id and loads the code only when it has to, so the id
 * covers everything baked into the isolate: the code and its declared hosts. Cloudflare charges for each different
 * one, so the id mustn't include the caller. Never throws: going over a limit comes back as an error too.
 */
export async function runServer(env: Env, ctx: ExecutionContext, server: ServerCode, scope: Omit<ServerScope, "manifest">, request: Request): Promise<ServerResult> {
  const exports = (ctx as unknown as { exports: Exports }).exports;
  const { manifest } = server;
  try {
    const worker = env.LOADER.get(`${server.id}:${scope.env}`, () => ({
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_als"],
      mainModule: "entry.js",
      modules: { "entry.js": ENTRY, "server.js": server.code },
      globalOutbound: exports.Outbound({ props: { appId: scope.appId, connects: manifest?.connects ?? [], services: manifest?.services ?? {} } }),
      limits: { cpuMs: 50, subRequests: 20 },
    }));
    const entry = worker.getEntrypoint() as unknown as { run(request: Request, lineform: LineformBinding): Promise<ServerResult> };
    const result = await entry.run(request, new LineformBinding(env, ctx, { ...scope, manifest }));
    // The app's code could have changed how lines are kept, so they're checked like any other input.
    const lines = LINES.safeParse(result.lines);
    return { response: result.response, error: result.error, lines: lines.success ? lines.data : [] };
  } catch (e) {
    return { error: { message: e instanceof Error ? e.message : String(e), stack: "" }, lines: [] };
  }
}
