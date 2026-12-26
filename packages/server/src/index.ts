// @euclid/server: what an app's server code (server/index.ts) imports. Types for the handlers and their context, the
// route() helper, and serve(), which the builder wraps around the app's export (ADR-031, docs/backends.md).

export type Role = "owner" | "admin" | "member";
export type User = { id: string; name: string; role: Role };

export type Doc<T = Record<string, unknown>> = T & { id: string; ownerId: string; createdAt: string; updatedAt: string };
type Scalar = string | number | boolean | null;
export type Condition = Scalar | { eq?: Scalar; ne?: Scalar; gt?: Scalar; gte?: Scalar; lt?: Scalar; lte?: Scalar; in?: Scalar[] };
export type Query = { where?: Record<string, Condition>; orderBy?: string; limit?: number; cursor?: string };
export type Page<T> = { items: Doc<T>[]; nextCursor?: string };
/** Write on someone's behalf, so the document is theirs (they can see and change it under the collection's rules). */
export type WriteOptions = { as?: string };

/** The app's documents, acting as the app: every document in this app and env, whatever the collection's access mode. */
export type Data = {
  get<T = Record<string, unknown>>(collection: string, id: string): Promise<Doc<T> | null>;
  query<T = Record<string, unknown>>(collection: string, query?: Query): Promise<Page<T>>;
  count(collection: string, where?: Query["where"]): Promise<number>;
  insert<T extends Record<string, unknown>>(collection: string, doc: T, options?: WriteOptions): Promise<Doc<T>>;
  set<T extends Record<string, unknown>>(collection: string, id: string, doc: T, options?: WriteOptions): Promise<Doc<T>>;
  update<T = Record<string, unknown>>(collection: string, id: string, patch: Record<string, unknown>): Promise<Doc<T>>;
  remove(collection: string, id: string): Promise<void>;
};

export type Person = { id: string; name: string; role: Role };
export type SpaceSummary = { id: string; name: string; people: number; role?: Role };
export type Invite = { id: string; url: string; code?: string; expiresAt: string; needsApproval: boolean };
export type JoinRequest = { id: string; person: { id: string; name: string }; spaceId: string | null; at: string };

/**
 * Sharing building blocks (ADR-033), the same ones Lineform's own screens use, for apps with their own rules. People
 * only ever join through invites they accept; these move people who are already in the app.
 */
export type People = {
  /** Make two people in the app connections, in this app and on Lineform (unless either removed the other before). */
  connect(a: string, b: string): Promise<void>;
  /** Who someone is connected with in this app: in a circles app, whose shared data they see. ctx.data sees everything. */
  connections(personId: string): Promise<string[]>;
};
export type Spaces = {
  /** Every space in the app, or one person's. */
  list(personId?: string): Promise<SpaceSummary[]>;
  /** A new space; its owner (default: the caller) must be in the app. Needs "sharing": "spaces". */
  create(name: string, ownerId?: string): Promise<{ id: string; name: string }>;
  /** Put someone already in the app into a space, or change their role there. */
  add(spaceId: string, personId: string, role?: Role): Promise<void>;
  remove(spaceId: string, personId: string): Promise<void>;
  rename(spaceId: string, name: string): Promise<void>;
};
export type Invites = {
  /**
   * A link to join (the caller's space in "spaces" apps; spaceId: null for the app with a space of their own). `code`
   * adds a short code to type in Lineform; `needsApproval` makes joining a request you answer with approve/decline.
   * From the caller, else the app's owner (`from` to choose someone in the app).
   */
  create(options?: { spaceId?: string | null; role?: "admin" | "member"; expiresInDays?: number; maxUses?: number; code?: boolean; needsApproval?: boolean; connect?: "everyone" | "sharer"; from?: string }): Promise<Invite>;
  /** People waiting for approval: all, or one space's. */
  requests(spaceId?: string | null): Promise<JoinRequest[]>;
  approve(requestId: string): Promise<void>;
  decline(requestId: string): Promise<void>;
};

export type Context = {
  /** Who called, for requests from the app (verified by Euclid). null for webhooks and schedules. */
  user: User | null;
  /** "preview" while a draft is being tried (test data), else "prod". */
  env: "prod" | "preview";
  /** Apps with "sharing": "spaces" (ADR-033): the caller's space. `data` reads and writes only inside it. Else null. */
  space: { id: string } | null;
  /** Everyone in the caller's space ("spaces" apps), else in the app; or one space's. */
  members(spaceId?: string): Promise<Person[]>;
  spaces: Spaces;
  invites: Invites;
  people: People;
  data: Data;
  /** Path parameters from route() patterns like "GET /posts/:id". */
  params: Record<string, string>;
};

export type Handler = (request: Request, ctx: Context) => Response | Promise<Response>;
export type Job = (ctx: Context) => void | Promise<void>;

export type Server = {
  /** Requests from the app: euclid.server.fetch("/path"). */
  requests?: Handler;
  /** Webhooks from other services: https://<euclid>/hooks/<appId>/<path>. Nobody is signed in. */
  hooks?: Handler;
  /** Scheduled jobs by the names in euclid.json "schedules". */
  schedules?: Record<string, Job>;
};

/**
 * A handler that picks by method and path: { "GET /leaderboard": …, "POST /posts/:id/like": … }. Unknown paths get
 * 404, and a known path with the wrong method gets 405.
 */
export function route(table: Record<string, Handler>): Handler {
  const routes = Object.entries(table).map(([key, handler]) => {
    const [method, pattern = "/"] = key.trim().split(/\s+/);
    return { method: method!.toUpperCase(), parts: pattern.split("/").filter(Boolean), handler };
  });
  return async (request, ctx) => {
    const path = new URL(request.url).pathname.split("/").filter(Boolean).map(decodeURIComponent);
    let pathMatched = false;
    for (const r of routes) {
      if (r.parts.length !== path.length) continue;
      const params: Record<string, string> = {};
      if (!r.parts.every((p, i) => (p.startsWith(":") ? ((params[p.slice(1)] = path[i]!), true) : p === path[i]))) continue;
      pathMatched = true;
      if (r.method === request.method || r.method === "ANY") return r.handler(request, { ...ctx, params });
    }
    return new Response(pathMatched ? "Method not allowed" : "Not found", { status: pathMatched ? 405 : 404 });
  };
}

// --- Used by the builder's generated entry; not for app code ---

type Binding = Data & {
  whoami(): Promise<{ appId: string; env: "prod" | "preview"; space?: string | null }>;
  members(spaceId?: string): Promise<Person[]>;
  spacesList(personId?: string): Promise<SpaceSummary[]>;
  spacesCreate(name: string, ownerId?: string): Promise<{ id: string; name: string }>;
  spacesAdd(spaceId: string, personId: string, role?: Role): Promise<void>;
  spacesRemove(spaceId: string, personId: string): Promise<void>;
  spacesRename(spaceId: string, name: string): Promise<void>;
  invitesCreate(options: Parameters<Invites["create"]>[0]): Promise<Invite>;
  invitesRequests(spaceId?: string | null): Promise<JoinRequest[]>;
  invitesAnswer(requestId: string, approve: boolean): Promise<unknown>;
  peopleConnect(a: string, b: string): Promise<void>;
  peopleConnections(personId: string): Promise<string[]>;
};

/**
 * Turns the app's Server into the isolate's fetch handler. Euclid calls it with the kind of call and the verified
 * user in headers it sets itself (callers' own x-euclid-* headers are stripped before they get here).
 */
export function serve(server: Server) {
  return {
    async fetch(request: Request, env: { EUCLID: Binding }) {
      const kind = request.headers.get("x-euclid-kind");
      const user = request.headers.get("x-euclid-user");
      const scope = await env.EUCLID.whoami();
      const e = env.EUCLID;
      const ctx: Context = {
        user: user ? (JSON.parse(user) as User) : null,
        env: scope.env,
        space: scope.space ? { id: scope.space } : null,
        data: e,
        params: {},
        members: (spaceId) => e.members(spaceId),
        spaces: {
          list: (personId) => e.spacesList(personId),
          create: (name, ownerId) => e.spacesCreate(name, ownerId),
          add: (spaceId, personId, role) => e.spacesAdd(spaceId, personId, role),
          remove: (spaceId, personId) => e.spacesRemove(spaceId, personId),
          rename: (spaceId, name) => e.spacesRename(spaceId, name),
        },
        invites: {
          create: (options = {}) => e.invitesCreate(options),
          requests: (spaceId) => e.invitesRequests(spaceId),
          approve: async (id) => void (await e.invitesAnswer(id, true)),
          decline: async (id) => void (await e.invitesAnswer(id, false)),
        },
        people: { connect: (a, b) => e.peopleConnect(a, b), connections: (personId) => e.peopleConnections(personId) },
      };
      try {
        if (kind === "request") return server.requests ? await server.requests(request, ctx) : new Response("This app's server has no requests handler", { status: 404 });
        if (kind === "hook") return server.hooks ? await server.hooks(request, { ...ctx, user: null }) : new Response("Not found", { status: 404 });
        if (kind === "schedule") {
          const job = server.schedules?.[request.headers.get("x-euclid-schedule") ?? ""];
          if (!job) return new Response("No such schedule", { status: 404 });
          await job({ ...ctx, user: null });
          return new Response(null, { status: 204 });
        }
        return new Response("Unknown call", { status: 400 });
      } catch (e) {
        console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
        return new Response("The app's server hit an error", { status: 500, headers: { "x-euclid-error": e instanceof Error ? e.message.slice(0, 500) : "error" } });
      }
    },
  };
}
