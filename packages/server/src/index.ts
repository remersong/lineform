// @lineform/server: what an app's server code (server/index.ts) imports. Types for the handlers and their context, the
// route() helper, and serve(), which the builder wraps around the app's export (ADR-031, docs/backends.md).

export type Role = "owner" | "admin" | "member";
export type User = { id: string; name: string; role: Role };

/** Someone who came by a link, without an account. `info` is what your guests.enter said about them; they can't change it. */
export type Guest = { id: string; name: string | null; info: Record<string, unknown>; link: string };

/** `_guest`: the guest who changed it last, if it was one. */
export type Doc<T = Record<string, unknown>> = T & { id: string; ownerId: string; createdAt: string; updatedAt: string; _guest?: { id: string; name: string | null; link?: string } };
type Scalar = string | number | boolean | null;
export type Condition = Scalar | { eq?: Scalar; ne?: Scalar; gt?: Scalar; gte?: Scalar; lt?: Scalar; lte?: Scalar; in?: Scalar[] };
export type Query = { where?: Record<string, Condition>; orderBy?: string; limit?: number; cursor?: string };
export type Page<T> = { items: Doc<T>[]; nextCursor?: string };
/**
 * `as`: write on someone's behalf, so the document is theirs. `on`: the item it belongs to ("on" collections). `to`: the
 * people it's sent to ("sent" collections).
 */
export type WriteOptions = { as?: string; on?: string; to?: string[] };
/** Save only if the item is still as you read it (`ifUnchanged: item.updatedAt`), else throw Conflict "changed". */
export type IfUnchanged = { ifUnchanged?: string };
/** Save only if there's no item with this id yet, else throw Conflict "exists". */
export type IfMissing = { ifMissing?: boolean };

/** One write in ctx.data.batch(). */
export type Write =
  | ({ insert: string; data: Record<string, unknown> } & WriteOptions)
  | ({ set: string; id: string; data: Record<string, unknown> } & WriteOptions & IfUnchanged & IfMissing)
  | ({ update: string; id: string; data: Record<string, unknown>; to?: string[] } & IfUnchanged)
  | { increment: string; id: string; by: Record<string, number> }
  | { remove: string; id: string };

/** Someone else got there first: the item changed since you read it, or already exists. Nothing was saved. */
export class Conflict extends Error {
  constructor(
    readonly code: "changed" | "exists",
    message: string,
  ) {
    super(message);
    this.name = "Conflict";
  }
}

export type Totals = { where?: Query["where"]; groupBy?: string | string[]; sum?: string | string[]; avg?: string | string[]; min?: string | string[]; max?: string | string[] };
/** `by`: the group's values, like { ownerId: "…" }. `sum`, `avg`, `min` and `max` hold the fields you asked for. */
export type TotalsRow = {
  by: Record<string, Scalar>;
  count: number;
  sum: Record<string, number>;
  avg: Record<string, number | null>;
  min: Record<string, Scalar>;
  max: Record<string, Scalar>;
};

/** Reading as one person: only what they may see. Use it for anything you send back to someone. */
export type DataView = {
  get<T = Record<string, unknown>>(collection: string, id: string): Promise<Doc<T> | null>;
  query<T = Record<string, unknown>>(collection: string, query?: Query): Promise<Page<T>>;
  count(collection: string, where?: Query["where"]): Promise<number>;
  aggregate(collection: string, totals?: Totals): Promise<TotalsRow[]>;
};

/** The app's documents, acting as the app: every document in this app and env, whatever the collection's access mode. */
export type Data = {
  /** What one person may see: `ctx.data.as(ctx.user.id).query("messages")`. */
  as(personId: string): DataView;
  get<T = Record<string, unknown>>(collection: string, id: string): Promise<Doc<T> | null>;
  query<T = Record<string, unknown>>(collection: string, query?: Query): Promise<Page<T>>;
  count(collection: string, where?: Query["where"]): Promise<number>;
  /**
   * Counts and totals over every matching item, not a page of them: aggregate("done", { groupBy: "ownerId", sum: "minutes" }) gives
   * [{ by: { ownerId }, count, sum: { minutes } }], biggest count first. Without groupBy, one row. Up to 1,000 groups.
   */
  aggregate(collection: string, totals?: Totals): Promise<TotalsRow[]>;
  insert<T extends Record<string, unknown>>(collection: string, doc: T, options?: WriteOptions): Promise<Doc<T>>;
  set<T extends Record<string, unknown>>(collection: string, id: string, doc: T, options?: WriteOptions & IfUnchanged & IfMissing): Promise<Doc<T>>;
  update<T = Record<string, unknown>>(collection: string, id: string, patch: Record<string, unknown>, options?: Pick<WriteOptions, "to"> & IfUnchanged): Promise<Doc<T>>;
  /** Add to number fields: increment("chores", id, { timesDone: 1 }). Every one counts, however many come at once. A missing field starts at 0; a missing item is an error. */
  increment<T = Record<string, unknown>>(collection: string, id: string, by: Record<string, number>): Promise<Doc<T>>;
  /** Up to 50 writes that all happen, or none do. Each item once. Returns the items, with null for removed ones. */
  batch(writes: Write[]): Promise<(Doc | null)[]>;
  remove(collection: string, id: string): Promise<void>;
};

export type Person = { id: string; name: string; role: Role };
export type GroupSummary = { id: string; name: string; people: number; role?: Role };
export type Invite = { id: string; url: string; code?: string; expiresAt: string; needsApproval: boolean };
export type JoinRequest = { id: string; person: { id: string; name: string }; groupId: string | null; at: string };

/**
 * People, groups and invites, the same ones Lineform's own screens use, for apps with their own rules. People
 * only ever join through invites they accept; these move people who are already in the app.
 */
export type People = {
  /** Make two people in the app connections, in this app and on Lineform (unless either removed the other before). */
  connect(a: string, b: string): Promise<void>;
  /** The ids of the people someone is connected with in this app. Use it as it is, or as the start of your own rules. */
  connections(personId: string): Promise<string[]>;
  /**
   * The ids of people with a block between them and this person, whoever made it. ctx.data.as() already leaves them out;
   * use this when your own rules decide who sees what. Don't tell people who blocked them.
   */
  blocked(personId: string): Promise<string[]>;
};
export type Groups = {
  /** Every group in the app, or one person's. */
  list(personId?: string): Promise<GroupSummary[]>;
  /** A new group; its owner (default: the caller) must be in the app. Needs "sharing": "groups". */
  create(name: string, ownerId?: string): Promise<{ id: string; name: string }>;
  /** Put someone already in the app into a group, or change their role there. */
  add(groupId: string, personId: string, role?: Role): Promise<void>;
  remove(groupId: string, personId: string): Promise<void>;
  rename(groupId: string, name: string): Promise<void>;
};
export type InviteOptions = {
  groupId?: string | null;
  role?: "admin" | "member";
  expiresInDays?: number;
  maxUses?: number;
  code?: boolean;
  needsApproval?: boolean;
  connectUs?: boolean;
  from?: string;
  /** The old name for groupId. */
  spaceId?: string | null;
};
export type Invites = {
  /**
   * A link to join (the caller's group in "groups" apps; groupId: null for the app with a group of their own). `code`
   * adds a short code to type in Lineform; `needsApproval` makes joining a request you answer with approve/decline.
   * From the caller, else the app's owner (`from` to choose someone in the app). In "connections" apps, joining connects
   * the two unless `connectUs` is false.
   */
  create(options?: InviteOptions): Promise<Invite>;
  /** People waiting for approval: all, or one group's. */
  requests(groupId?: string | null): Promise<JoinRequest[]>;
  approve(requestId: string): Promise<void>;
  decline(requestId: string): Promise<void>;
};

export type Guests = {
  /**
   * Ends a guest's visit on every device, right away: when a PIN is changed or its person removed. `id` is the one your `enter` returned, or
   * ctx.guest.id. They can come back if `enter` lets them, so change that first.
   */
  signOut(id: string): Promise<void>;
};

export type Context = {
  /** Who called, for requests from the app (verified by Lineform). null for webhooks and schedules. */
  user: User | null;
  /** The guest who called, in guests.requests. Else null. */
  guest: Guest | null;
  guests: Guests;
  /** "preview" while a draft is being tried (test data), else "prod". */
  env: "prod" | "preview";
  /** Apps with "sharing": "groups": the caller's group. `data` reads and writes only inside it. Else null. */
  group: { id: string } | null;
  /** Everyone in the caller's group ("groups" apps), else in the app; or one group's. */
  members(groupId?: string): Promise<Person[]>;
  groups: Groups;
  /** The old names for group and groups. */
  space: { id: string } | null;
  spaces: Groups;
  invites: Invites;
  people: People;
  data: Data;
  /**
   * The same context inside one group ("groups" apps). Webhooks and jobs start outside every group, so use it to read and write a
   * group's data: for (const g of await ctx.groups.list()) await (await ctx.inGroup(g.id)).data.count("chores").
   */
  inGroup(groupId: string): Promise<Context>;
  /** A value the owner set on the app's page, for a name listed under "secrets" in lineform.json. Throws if it isn't set yet. */
  secret(name: string): Promise<string>;
  /** Path parameters from route() patterns like "GET /posts/:id". */
  params: Record<string, string>;
};

export type Handler = (request: Request, ctx: Context) => Response | Promise<Response>;
export type Job = (ctx: Context) => void | Promise<void>;

/** What someone typed to get in, and the link they came by. */
export type Entering = { link: { id: string; name: string }; answers: Record<string, string> };
/**
 * Whether they get in. `error` is shown to them. `id`: who this is in your app (a cleaner's id), so they're the same guest on any phone. `name`: what to
 * call them. `info`: anything the app should know, up to 4 KB; the guest sees it but can't change it. `hours`: how long until they have to get in
 * again (90 days unless you say).
 */
export type Entered = { error: string } | { id?: string; name?: string | null; info?: Record<string, unknown>; hours?: number };

export type Server = {
  /**
   * Guests (ADR-047). `enter` decides who gets in, if lineform.json has "guests": { "enter": "server" }; Lineform limits wrong answers. `requests` is for
   * their lineform.server.fetch calls, with ctx.guest and no ctx.user. They never reach the other `requests`.
   */
  guests?: { enter?: (entering: Entering, ctx: Context) => Entered | Promise<Entered>; requests?: Handler };
  /** Requests from the app: lineform.server.fetch("/path"). */
  requests?: Handler;
  /**
   * Webhooks from other services: https://<lineform>/hooks/<appId>/<path>, always the live version. Nobody is signed in and anyone can
   * call it, so check the sender first (a secret in a header, or a signature of the body).
   */
  hooks?: Handler;
  /** Scheduled jobs by the names in lineform.json "schedules". */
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

type Binding = Omit<Data, "as" | "get" | "query" | "count" | "aggregate"> & {
  aggregate(collection: string, totals?: Totals, person?: string): Promise<TotalsRow[]>;
  get<T>(collection: string, id: string, person?: string): Promise<Doc<T> | null>;
  query<T>(collection: string, query?: Query, person?: string): Promise<Page<T>>;
  count(collection: string, where?: Query["where"], person?: string): Promise<number>;
  inSpace(spaceId: string): Promise<Binding>;
  secret(name: string): Promise<string>;
  whoami(): Promise<{ appId: string; env: "prod" | "preview"; space?: string | null }>;
  members(spaceId?: string): Promise<Person[]>;
  spacesList(personId?: string): Promise<GroupSummary[]>;
  spacesCreate(name: string, ownerId?: string): Promise<{ id: string; name: string }>;
  spacesAdd(spaceId: string, personId: string, role?: Role): Promise<void>;
  spacesRemove(spaceId: string, personId: string): Promise<void>;
  spacesRename(spaceId: string, name: string): Promise<void>;
  invitesCreate(options: Omit<InviteOptions, "groupId">): Promise<Invite>;
  invitesRequests(spaceId?: string | null): Promise<(Omit<JoinRequest, "groupId"> & { spaceId: string | null })[]>;
  invitesAnswer(requestId: string, approve: boolean): Promise<unknown>;
  guestsSignOut(id: string): Promise<void>;
  peopleConnect(a: string, b: string): Promise<void>;
  peopleConnections(personId: string): Promise<string[]>;
  peopleBlocked(personId: string): Promise<string[]>;
};

/** A condition that wasn't met comes back as data, since errors keep only their message on the way here. */
async function saved<T>(write: Promise<T>): Promise<T> {
  const out = await write;
  const c = out as { _conflict?: "changed" | "exists"; message?: string } | null;
  if (c?._conflict) throw new Conflict(c._conflict, c.message ?? "");
  return out;
}

async function contextFor(e: Binding, user: User | null, guest: Guest | null = null): Promise<Context> {
  const scope = await e.whoami();
  const group = scope.space ? { id: scope.space } : null;
  const groups: Groups = {
    list: (personId) => e.spacesList(personId),
    create: (name, ownerId) => e.spacesCreate(name, ownerId),
    add: (groupId, personId, role) => e.spacesAdd(groupId, personId, role),
    remove: (groupId, personId) => e.spacesRemove(groupId, personId),
    rename: (groupId, name) => e.spacesRename(groupId, name),
  };
  const data: Data = {
    as: (person) => {
      // A missing id must never read as "no limit".
      if (typeof person !== "string" || !person) throw new Error("ctx.data.as needs a person's id, like ctx.user.id or ctx.guest.id");
      return {
        get: (collection, id) => e.get(collection, id, person),
        query: (collection, query) => e.query(collection, query, person),
        count: (collection, where) => e.count(collection, where, person),
        aggregate: (collection, totals) => e.aggregate(collection, totals, person),
      };
    },
    get: (collection, id) => e.get(collection, id),
    query: (collection, query) => e.query(collection, query),
    count: (collection, where) => e.count(collection, where),
    aggregate: (collection, totals) => e.aggregate(collection, totals),
    insert: (collection, doc, options) => e.insert(collection, doc, options),
    set: (collection, id, doc, options) => saved(e.set(collection, id, doc, options)),
    update: (collection, id, patch, options) => saved(e.update(collection, id, patch, options)),
    increment: (collection, id, by) => e.increment(collection, id, by),
    batch: (writes) => saved(e.batch(writes)),
    remove: (collection, id) => e.remove(collection, id),
  };
  return {
    user,
    guest,
    env: scope.env,
    group,
    space: group,
    data,
    params: {},
    inGroup: async (groupId) => contextFor(await e.inSpace(groupId), user, guest),
    secret: (name) => e.secret(name),
    members: (groupId) => e.members(groupId),
    groups,
    spaces: groups,
    invites: {
      create: ({ groupId, ...options } = {}) => e.invitesCreate({ ...options, ...(groupId !== undefined && { spaceId: groupId }) }),
      requests: async (groupId) => (await e.invitesRequests(groupId)).map((r) => ({ ...r, groupId: r.spaceId })),
      approve: async (id) => void (await e.invitesAnswer(id, true)),
      decline: async (id) => void (await e.invitesAnswer(id, false)),
    },
    guests: { signOut: (id) => e.guestsSignOut(id) },
    people: { connect: (a, b) => e.peopleConnect(a, b), connections: (personId) => e.peopleConnections(personId), blocked: (personId) => e.peopleBlocked(personId) },
  };
}

/**
 * Turns the app's Server into the isolate's fetch handler. Lineform calls it with the kind of call and the verified
 * user in headers it sets itself (callers' own x-lineform-* headers are stripped before they get here).
 */
export function serve(server: Server) {
  return {
    async fetch(request: Request, env: { LINEFORM: Binding }) {
      const kind = request.headers.get("x-lineform-kind");
      const user = request.headers.get("x-lineform-user");
      const guest = request.headers.get("x-lineform-guest");
      const ctx = await contextFor(env.LINEFORM, user ? (JSON.parse(user) as User) : null, guest ? (JSON.parse(decodeURIComponent(guest)) as Guest) : null);
      try {
        if (kind === "request") return server.requests ? await server.requests(request, ctx) : new Response("This app's server has no requests handler", { status: 404 });
        if (kind === "guest-request") return server.guests?.requests ? await server.guests.requests(request, ctx) : new Response("Guests can't use this app's server (guests.requests)", { status: 403 });
        if (kind === "guest-enter") return server.guests?.enter ? Response.json(await server.guests.enter((await request.json()) as Entering, ctx)) : new Response("No guests.enter", { status: 404 });
        if (kind === "hook") return server.hooks ? await server.hooks(request, { ...ctx, user: null }) : new Response("Not found", { status: 404 });
        if (kind === "schedule") {
          const job = server.schedules?.[request.headers.get("x-lineform-schedule") ?? ""];
          if (!job) return new Response("No such schedule", { status: 404 });
          await job({ ...ctx, user: null });
          return new Response(null, { status: 204 });
        }
        return new Response("Unknown call", { status: 400 });
      } catch (e) {
        // Not a mistake in the app: tell the caller, who can read again and retry.
        if (e instanceof Conflict && (kind === "request" || kind === "guest-request")) return Response.json({ error: { code: e.code, message: e.message } }, { status: 409 });
        console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
        return new Response("The app's server hit an error", { status: 500, headers: { "x-lineform-error": e instanceof Error ? e.message.slice(0, 500) : "error" } });
      }
    },
  };
}
