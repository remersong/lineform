// Guests (ADR-047): people who use an app from a link, without an account.
// - /v1/apps/:appId/guest-links and /guests: for the app's owner and admins, on the app's page.
// - /v1/guest/*: for the web shell's /g/<token> page. Nobody is signed in; the link and then the session say who's asking. Both are
//   sent in the body, and only ever held by the shell: the app gets a 15-minute app token, like everyone else.
import { ageRatingOf, appCsp, capabilitiesOf, MIN_AGE, hasGuests, type Manifest } from "@lineform/contracts";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { appForMember, requireAdmin } from "./apps";
import { requireAccount } from "./auth";
import { signBundleSegment } from "./bundles";
import type { AppEnv, Env } from "./env";
import { ApiError, conflict, forbidden, invalid, notFound, parseJson } from "./errors";
import { GUEST_FROM, GUEST_VALID, newGuestId } from "./guest-access";
import { decryptSecret, encryptSecret } from "./integrations";
import { rateLimited } from "./rate";
import { normalizeCode } from "./invites";
import { reportAppAsGuest, ReportBody } from "./reports";
import { askDoor } from "./server";
import { requireSpace } from "./spaces";
import { APP_TOKEN_TTL_SECONDS, GUEST_LINK_PREFIX, GUEST_SESSION_PREFIX, hashToken, randomToken, signAppToken } from "./tokens";
import { hasBadWords } from "./words";

const MAX_LINKS = 50;
const STAY_HOURS = 24 * 90;
const DRAFT_LINK_DAYS = 7;
/** Wrong codes or answers before someone has to wait: from one address, and by everyone with the link together. */
const TRIES = { each: 8, eachMinutes: 15, all: 40, allMinutes: 60 };

const now = () => new Date().toISOString();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const ahead = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

// --- The app's page: links and guests ---

export const guestLinkRoutes = new Hono<AppEnv>();
guestLinkRoutes.use("/:appId/guest-links", requireAccount);
guestLinkRoutes.use("/:appId/guest-links/*", requireAccount);
guestLinkRoutes.use("/:appId/guests", requireAccount);
guestLinkRoutes.use("/:appId/guests/*", requireAccount);

const adminOf = async (c: Context<AppEnv>) => {
  const app = await appForMember(c.env.DB, c.req.param("appId")!, c.get("account").id);
  requireAdmin(app);
  return app;
};

const manifestOf = async (db: D1Database, appId: string, deploymentId: string | null) => {
  const row = deploymentId ? await db.prepare("select manifest from deployments where id = ? and app_id = ?").bind(deploymentId, appId).first<{ manifest: string | null }>() : null;
  return row?.manifest ? (JSON.parse(row.manifest) as Manifest) : null;
};

type LinkRow = {
  id: string; name: string; token_cipher: string; code_cipher: string | null; space_name: string | null; deployment_id: string | null; version: number | null;
  created_at: string; expires_at: string | null; people: number; last_used: string | null;
};
const SELECT_LINK = `select l.*, s.name as space_name, d.number as version,
    (select count(distinct x.guest_id) from guest_sessions x join app_guests g on g.id = x.guest_id where x.link_id = l.id and g.removed_at is null) as people,
    (select max(g.last_seen_at) from guest_sessions x join app_guests g on g.id = x.guest_id where x.link_id = l.id) as last_used
  from guest_links l left join spaces s on s.id = l.space_id left join deployments d on d.id = l.deployment_id`;

/** Encrypted for the link it belongs to, so a row can't be moved to another. */
const seal = (env: Env, appId: string, what: string, value: string) => encryptSecret(env.SECRETS_KEY, appId, `guest-link:${what}`, value);
const unseal = (env: Env, appId: string, what: string, stored: string) => decryptSecret(env.SECRETS_KEY, appId, `guest-link:${what}`, stored);

async function toLink(env: Env, origin: string, appId: string, r: LinkRow) {
  return {
    id: r.id,
    name: r.name,
    url: `${origin}/g/${await unseal(env, appId, `${r.id}:token`, r.token_cipher)}`,
    code: r.code_cipher && (await unseal(env, appId, `${r.id}:code`, r.code_cipher)),
    group: r.space_name,
    /** The draft it opens with test data, or null for the live app. */
    draft: r.version,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    people: r.people,
    lastUsedAt: r.last_used,
  };
}

const LinkName = z.string().trim().min(1).max(40);
/** What people type: letters and numbers count, spaces, dashes and case don't. */
const Code = z.string().max(40).refine((v) => normalizeCode(v).length >= 4, "A code needs at least 4 letters or numbers");
const codeHash = (linkId: string, code: string) => hashToken(`${linkId}:${normalizeCode(code)}`);

guestLinkRoutes.get("/:appId/guest-links", async (c) => {
  const app = await adminOf(c);
  const manifest = await manifestOf(c.env.DB, app.id, app.live_deployment_id);
  const { results } = await c.env.DB.prepare(`${SELECT_LINK} where l.app_id = ? and (l.expires_at is null or l.expires_at > ?) order by l.created_at`).bind(app.id, now()).all<LinkRow>();
  const origin = new URL(c.req.url).origin;
  return c.json({
    /** Whether the live version lets guests do anything, and whether it asks them in itself. */
    ready: hasGuests(manifest),
    ownDoor: manifest?.guests?.enter === "server",
    links: await Promise.all(results.map((r) => toLink(c.env, origin, app.id, r))),
  });
});

guestLinkRoutes.post("/:appId/guest-links", async (c) => {
  const app = await adminOf(c);
  const body = await parseJson(c.req.raw, z.object({ name: LinkName, code: Code.nullish(), spaceId: z.string().max(64).optional(), deploymentId: z.string().max(64).optional() }).strict());
  const { DB } = c.env;
  if (app.taken_down) throw forbidden("Lineform took this app down");
  const manifest = await manifestOf(DB, app.id, body.deploymentId ?? app.live_deployment_id);
  if (!manifest) throw body.deploymentId ? notFound("No such version") : conflict("This app has no live version yet");
  if (!hasGuests(manifest)) throw conflict(`Nothing in ${app.name} is open to guests yet. Its code says what they can see and change ("guests" in lineform.json)`);
  if (forGrownUps(manifest, app.min_age)) throw conflict(`${app.name} is for people ${ageRatingOf(manifest, app.min_age)} and over, so it only opens with an account, where we know how old someone is`);
  const groups = manifest.sharing === "groups" || manifest.sharing === "spaces" || (typeof manifest.sharing === "object" && manifest.sharing.groups === "spaces");
  if (groups && !body.spaceId) throw invalid("Choose which group the link is for");
  // Being an admin of the app isn't enough: a link shows a group's things to others, so it takes someone in that group.
  const space = body.spaceId ? await requireSpace(DB, app.id, body.spaceId, c.get("account").id) : null;
  const count = await DB.prepare("select count(*) as n from guest_links where app_id = ? and (expires_at is null or expires_at > ?)").bind(app.id, now()).first<{ n: number }>();
  if (count!.n >= MAX_LINKS) throw conflict(`An app can have ${MAX_LINKS} guest links. Turn off one you don't use`);
  const id = crypto.randomUUID();
  const token = randomToken(GUEST_LINK_PREFIX);
  await DB.prepare(
    "insert into guest_links (id, app_id, space_id, deployment_id, name, token_hash, token_cipher, code_hash, code_cipher, created_by, expires_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      id, app.id, space?.id ?? null, body.deploymentId ?? null, body.name, await hashToken(token), await seal(c.env, app.id, `${id}:token`, token),
      body.code ? await codeHash(id, body.code) : null, body.code ? await seal(c.env, app.id, `${id}:code`, body.code.trim()) : null,
      c.get("account").id, body.deploymentId ? ahead(24 * DRAFT_LINK_DAYS) : null,
    )
    .run();
  const row = await DB.prepare(`${SELECT_LINK} where l.id = ?`).bind(id).first<LinkRow>();
  return c.json(await toLink(c.env, new URL(c.req.url).origin, app.id, row!), 201);
});

const linkOf = async (c: Context<AppEnv>, appId: string) => {
  const row = await c.env.DB.prepare(`${SELECT_LINK} where l.id = ? and l.app_id = ?`).bind(c.req.param("linkId"), appId).first<LinkRow>();
  if (!row) throw notFound("No such link");
  return row;
};

// A new code, or none, also asks everyone who came by the link to come in again.
guestLinkRoutes.patch("/:appId/guest-links/:linkId", async (c) => {
  const app = await adminOf(c);
  const link = await linkOf(c, app.id);
  const body = await parseJson(c.req.raw, z.object({ name: LinkName.optional(), code: Code.nullable().optional() }).strict());
  const { DB } = c.env;
  const statements = [];
  if (body.name) statements.push(DB.prepare("update guest_links set name = ? where id = ?").bind(body.name, link.id));
  if (body.code !== undefined) {
    statements.push(
      DB.prepare("update guest_links set code_hash = ?, code_cipher = ? where id = ?").bind(
        body.code ? await codeHash(link.id, body.code) : null, body.code ? await seal(c.env, app.id, `${link.id}:code`, body.code.trim()) : null, link.id,
      ),
      DB.prepare("delete from guest_sessions where link_id = ?").bind(link.id),
    );
  }
  if (statements.length) await DB.batch(statements);
  return c.json(await toLink(c.env, new URL(c.req.url).origin, app.id, await linkOf(c, app.id)));
});

/** Turns it off: whoever came by it is out at once. What they added stays. */
guestLinkRoutes.delete("/:appId/guest-links/:linkId", async (c) => {
  const app = await adminOf(c);
  await c.env.DB.prepare("delete from guest_links where id = ?").bind((await linkOf(c, app.id)).id).run();
  return c.body(null, 204);
});

guestLinkRoutes.get("/:appId/guests", async (c) => {
  const app = await adminOf(c);
  const { results } = await c.env.DB.prepare(
    `select g.id, g.key, g.name, g.link_name, g.last_seen_at, g.removed_at from app_guests g where g.app_id = ? and g.env = 'prod'
       and case when g.removed_at is null then exists (select 1 from guest_sessions s where s.guest_id = g.id and s.expires_at > ?) else g.key is not null end
     order by g.removed_at is not null, g.last_seen_at desc limit 100`,
  )
    .bind(app.id, now())
    .all<{ id: string; key: string | null; name: string | null; link_name: string; last_seen_at: string; removed_at: string | null }>();
  // known: the app checked who this is, so removing them holds until they're let back in. Anyone else could open the link again.
  return c.json({ guests: results.map((g) => ({ id: g.id, name: g.name, link: g.link_name, lastSeenAt: g.last_seen_at, known: g.key !== null, removed: g.removed_at !== null })) });
});

guestLinkRoutes.delete("/:appId/guests/:guestId", async (c) => {
  const app = await adminOf(c);
  const r = await c.env.DB.prepare("update app_guests set removed_at = ? where id = ? and app_id = ?").bind(now(), c.req.param("guestId"), app.id).run();
  if (!r.meta.changes) throw notFound("No such guest");
  return c.body(null, 204);
});

/** Lets someone back in who was removed. */
guestLinkRoutes.post("/:appId/guests/:guestId/restore", async (c) => {
  const app = await adminOf(c);
  await c.env.DB.prepare("update app_guests set removed_at = null where id = ? and app_id = ?").bind(c.req.param("guestId"), app.id).run();
  return c.body(null, 204);
});

// --- Coming in by a link ---

export const guestRoutes = new Hono<AppEnv>();

type Link = {
  id: string; app_id: string; space_id: string | null; space_name: string | null; name: string; code_hash: string | null; draft: string | null;
  app_name: string; icon: string | null; color: string | null; icon_design: string | null; dep_id: string; number: number; files_json: string; manifest: string | null; min_age: number | null;
};

const forGrownUps = (m: Manifest | null, floor: number | null) => (ageRatingOf(m, floor) ?? 0) > MIN_AGE;

async function findLink(db: D1Database, token: string) {
  const link = token.startsWith(GUEST_LINK_PREFIX)
    ? await db
        .prepare(
          `select l.id, l.app_id, l.space_id, s.name as space_name, l.name, l.code_hash, l.deployment_id as draft, a.name as app_name, a.icon, a.color, a.icon_design, a.min_age,
             d.id as dep_id, d.number, d.files_json, d.manifest
           from guest_links l join apps a on a.id = l.app_id join deployments d on d.id = coalesce(l.deployment_id, a.live_deployment_id) and d.status = 'ready'
             left join spaces s on s.id = l.space_id
           where l.token_hash = ? and (l.expires_at is null or l.expires_at > ?) and a.taken_down is null`,
        )
        .bind(await hashToken(token), now())
        .first<Link>()
    : null;
  if (!link) throw notFound("This link doesn't work any more. Ask whoever sent it for a new one");
  const manifest = link.manifest ? (JSON.parse(link.manifest) as Manifest) : null;
  if (!hasGuests(manifest)) throw notFound(`${link.app_name} isn't open to guests right now`);
  // Nobody asks a guest how old they are, so these need an account (ADR-052).
  if (forGrownUps(manifest, link.min_age)) throw forbidden(`${link.app_name} is for people ${ageRatingOf(manifest, link.min_age)} and over, so you need a Lineform account to open it. Ask whoever sent this for an invite`);
  return { ...link, manifest, env: link.draft ? ("preview" as const) : ("prod" as const), door: manifest?.guests?.enter === "server" };
}
type Found = Awaited<ReturnType<typeof findLink>>;

type Session = { id: string; guest_id: string; name: string | null; info: string | null };
async function findSession(db: D1Database, link: Found, key: string | undefined) {
  if (!key?.startsWith(GUEST_SESSION_PREFIX)) return null;
  const at = now();
  return db.prepare(`select s.id, s.guest_id, g.name, g.info from ${GUEST_FROM} where s.token_hash = ? and s.link_id = ? and ${GUEST_VALID}`).bind(await hashToken(key), link.id, at, at).first<Session>();
}

const appOf = (link: Found) => ({ id: link.app_id, name: link.app_name, icon: link.icon, color: link.color, iconDesign: link.icon_design ? JSON.parse(link.icon_design) : null });

async function tokenFor(env: Env, link: Found, session: Session) {
  const at = Math.floor(Date.now() / 1000);
  const claims = { sub: session.guest_id, app: link.app_id, env: link.env, role: "guest" as const, dep: link.dep_id, gs: session.id, ...(link.space_id && { space: link.space_id }) };
  return { appToken: await signAppToken(claims, env.APP_TOKEN_SECRET, at), appTokenExpiresAt: new Date((at + APP_TOKEN_TTL_SECONDS) * 1000).toISOString() };
}

/** What the shell needs to run the app: for a guest who's in, or, without a session, for an app that shows its own way in. */
async function launch(c: Context<AppEnv>, link: Found, session: Session | null) {
  const { origin } = new URL(c.req.url);
  const segment = await signBundleSegment(c.env.APP_TOKEN_SECRET, link.dep_id, session?.guest_id ?? link.id);
  return {
    app: appOf(link),
    step: session ? ("in" as const) : ("door" as const),
    deployment: { id: link.dep_id, number: link.number },
    env: link.env,
    bundle: { baseUrl: `${origin}/b/${segment}/${link.dep_id}/` },
    csp: appCsp(origin, link.manifest?.connects),
    connects: capabilitiesOf(link.manifest).connects,
    user: { id: session?.guest_id ?? "", displayName: session?.name ?? null },
    info: session?.info ? JSON.parse(session.info) : {},
    ...(link.space_id && session && { space: { id: link.space_id, name: link.space_name! } }),
    ...(session && (await tokenFor(c.env, link, session))),
  };
}

type NewGuest = { key?: string; name?: string | null; info?: unknown; hours: number };

/** Lets someone in: a new guest, or for one the app knows, the same as last time. Returns the secret their browser keeps. */
async function letIn(db: D1Database, link: Found, g: NewGuest) {
  const info = g.info === undefined ? null : JSON.stringify(g.info);
  const row = await db
    .prepare(
      `insert into app_guests (id, app_id, env, key, name, info, link_name) values (?, ?, ?, ?, ?, ?, ?)
       on conflict (app_id, env, key) do update set name = coalesce(excluded.name, name), info = excluded.info, link_name = excluded.link_name, last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       returning id, name, removed_at`,
    )
    .bind(newGuestId(), link.app_id, link.env, g.key ?? null, g.name ?? null, info, link.name)
    .first<{ id: string; name: string | null; removed_at: string | null }>();
  if (row!.removed_at) throw forbidden(`You can't use ${link.app_name} any more`);
  const id = crypto.randomUUID();
  const key = randomToken(GUEST_SESSION_PREFIX);
  await db.prepare("insert into guest_sessions (id, guest_id, link_id, token_hash, expires_at) values (?, ?, ?, ?, ?)").bind(id, row!.id, link.id, await hashToken(key), ahead(g.hours)).run();
  return { key, session: { id, guest_id: row!.id, name: row!.name, info } satisfies Session };
}

/** Where a request comes from, as a hash that means nothing without our key. */
const addressOf = (c: Context<AppEnv>) => hashToken(`${c.env.APP_TOKEN_SECRET}:${c.req.header("cf-connecting-ip") ?? "unknown"}`);

/**
 * Counts a try before it's checked, so many at once can't slip past, and takes it back if it was right. Stops at the limit.
 */
async function countTry(c: Context<AppEnv>, link: Found) {
  const { DB } = c.env;
  const id = crypto.randomUUID();
  const who = await addressOf(c);
  await DB.prepare("insert into guest_tries (id, link_id, who) values (?, ?, ?)").bind(id, link.id, who).run();
  const n = await DB.prepare("select count(*) as everyone, coalesce(sum(who = ? and at > ?), 0) as theirs from guest_tries where link_id = ? and at > ?")
    .bind(who, ago(TRIES.eachMinutes), link.id, ago(TRIES.allMinutes))
    .first<{ everyone: number; theirs: number }>();
  if (n!.theirs > TRIES.each || n!.everyone > TRIES.all) throw new ApiError(429, "rate_limited", "Too many tries. Wait a while, then try again");
  return () => DB.prepare("delete from guest_tries where id = ?").bind(id).run();
}

const Token = z.string().min(1).max(100);
const Name = z.string().trim().min(1).max(40);

// Opening a link: straight in, or what it takes to get in. `key` is what this browser was given last time.
guestRoutes.post("/open", async (c) => {
  const body = await parseJson(c.req.raw, z.object({ token: Token, key: Token.optional() }).strict());
  const link = await findLink(c.env.DB, body.token);
  const session = await findSession(c.env.DB, link, body.key);
  if (session) return c.json(await launch(c, link, session));
  if (link.code_hash) return c.json({ app: appOf(link), step: "code" });
  if (link.door) return c.json(await launch(c, link, null));
  if (rateLimited(`guest-new:${link.id}`, 300) || rateLimited(`guest-new:${await addressOf(c)}`, 30)) throw new ApiError(429, "rate_limited", "Too many people at once. Try again in a minute");
  const { key, session: fresh } = await letIn(c.env.DB, link, { hours: STAY_HOURS });
  return c.json({ key, ...(await launch(c, link, fresh)) });
});

/** What an app's guests.enter may answer. */
const Entered = z.union([
  z.object({ error: z.string().min(1).max(200) }),
  z.object({
    id: z.string().min(1).max(100).optional(),
    name: z.string().trim().min(1).max(40).nullish(),
    info: z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 4096, "info is limited to 4 KB").optional(),
    hours: z.number().min(1).max(24 * 365).optional(),
  }).strict(),
]);

// Getting in with a code (Lineform's screen), the app's own answers, or both: the code first, and again with the answers.
guestRoutes.post("/enter", async (c) => {
  const body = await parseJson(
    c.req.raw,
    z.object({ token: Token, code: z.string().max(40).optional(), answers: z.record(z.string().max(40), z.string().max(200)).refine((a) => Object.keys(a).length <= 10, "Up to 10 answers").optional() }).strict(),
  );
  const link = await findLink(c.env.DB, body.token);
  if (!link.code_hash && !link.door) throw conflict("This link needs nothing to get in");
  const rightAfterAll = await countTry(c, link);
  if (link.code_hash && (!body.code || (await codeHash(link.id, body.code)) !== link.code_hash)) throw new ApiError(403, "not_let_in", "That code isn't right");
  if (!link.door) {
    await rightAfterAll();
    const { key, session } = await letIn(c.env.DB, link, { hours: STAY_HOURS });
    return c.json({ key, ...(await launch(c, link, session)) });
  }
  if (!body.answers) {
    await rightAfterAll();
    return c.json(await launch(c, link, null));
  }
  const scope = { appId: link.app_id, env: link.env, space: link.space_id ?? undefined, origin: new URL(c.req.url).origin };
  const answer = Entered.safeParse(await askDoor(c.env, c.executionCtx as ExecutionContext, link.dep_id, scope, { link: { id: link.id, name: link.name }, answers: body.answers }));
  if (!answer.success) {
    await rightAfterAll(); // the app's fault, not theirs
    console.error("guests.enter", z.prettifyError(answer.error));
    throw new ApiError(502, "server_failed", `${link.app_name} couldn't check that. Try again in a moment`);
  }
  if ("error" in answer.data) throw new ApiError(403, "not_let_in", answer.data.error);
  const { id, name, info, hours } = answer.data;
  await rightAfterAll();
  const { key, session } = await letIn(c.env.DB, link, { key: id, name: name && !hasBadWords(name) ? name : null, info, hours: hours ?? STAY_HOURS });
  return c.json({ key, ...(await launch(c, link, session)) });
});

/** The session behind a link and key, or the same answer the data API gives when it's over. */
async function inBy(c: Context<AppEnv>, body: { token: string; key: string }) {
  const link = await findLink(c.env.DB, body.token);
  const session = await findSession(c.env.DB, link, body.key);
  if (!session) throw new ApiError(401, "guest_ended", "Your visit ended. Open the link again");
  return { link, session };
}

// A fresh app token. Coming back keeps someone in, unless the app decided for how long.
guestRoutes.post("/token", async (c) => {
  const { link, session } = await inBy(c, await parseJson(c.req.raw, z.object({ token: Token, key: Token }).strict()));
  const { DB } = c.env;
  await DB.batch([
    DB.prepare("update app_guests set last_seen_at = ? where id = ?").bind(now(), session.guest_id),
    ...(link.door ? [] : [DB.prepare("update guest_sessions set expires_at = ? where id = ?").bind(ahead(STAY_HOURS), session.id)]),
  ]);
  return c.json(await tokenFor(c.env, link, session));
});

// For apps that ask who you are (<AskName />). Someone the app already knows by name keeps that name.
guestRoutes.post("/name", async (c) => {
  const { name, ...by } = await parseJson(c.req.raw, z.object({ token: Token, key: Token, name: Name }).strict());
  if (hasBadWords(name)) throw invalid("That name has a word that isn't allowed");
  const { session } = await inBy(c, by);
  const r = await c.env.DB.prepare("update app_guests set name = ? where id = ? and (key is null or name is null)").bind(name, session.guest_id).run();
  if (!r.meta.changes) throw forbidden("Your name comes from the app here");
  return c.json({ name });
});

guestRoutes.post("/leave", async (c) => {
  const { session } = await inBy(c, await parseJson(c.req.raw, z.object({ token: Token, key: Token }).strict()));
  await c.env.DB.prepare("delete from guest_sessions where id = ?").bind(session.id).run();
  return c.body(null, 204);
});

// Anyone with a link can report the app to Lineform's moderators, in or not.
guestRoutes.post("/report", async (c) => {
  const { token, ...report } = await parseJson(c.req.raw, ReportBody.extend({ token: Token }));
  const link = await findLink(c.env.DB, token);
  if (rateLimited(`guest-report:${await addressOf(c)}`, 5)) throw new ApiError(429, "rate_limited", "That's enough reports for now. Thank you");
  await reportAppAsGuest(c.env.DB, link.app_id, report);
  return c.json({ ok: true }, 201);
});

/** Daily: forgets sessions that ran out, old wrong tries, and visitors nobody knows who left nothing behind. */
export async function forgetGuests(db: D1Database) {
  await db.batch([
    db.prepare("delete from guest_sessions where expires_at < ?").bind(now()),
    db.prepare("delete from guest_links where expires_at < ?").bind(now()),
    db.prepare("delete from guest_tries where at < ?").bind(ago(24 * 60)),
    db.prepare(
      `delete from app_guests where key is null and not exists (select 1 from guest_sessions s where s.guest_id = app_guests.id)
         and not exists (select 1 from documents d where d.guest_id = app_guests.id)
         and not exists (select 1 from documents d where d.app_id = app_guests.app_id and d.changed_by_guest = app_guests.id)`,
    ),
  ]);
}
