// Profiles (ADR-036): your name, picture and a line about you, and the apps your friends see. An app shows on a profile
// if it's live, its owner allows it, and the person shows it. Friends see all of it; people who only share an app with
// you, or asked to be friends, see your name and picture.
import { sharingOf } from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { deleteCookie } from "hono/cookie";
import { deleteAccount } from "./account";
import { requireAccount, SESSION_COOKIE } from "./auth";
import { isBlocked } from "./blocks";
import { liveManifest } from "./connections";
import type { Account, AppEnv, Role } from "./env";
import { forbidden, invalid, notFound, parseJson } from "./errors";
import { friendStatus, type FriendStatus } from "./friends";
import { peopleFor } from "./people";
import { NAME, ON_PROFILE, pictureUrl, removePicture } from "./person";
import { randomToken } from "./tokens";
import { assertClean } from "./words";

const MAX_PICTURE = 200 * 1024;

type ProfileApp = { id: string; name: string; icon: string | null; color: string | null; iconDesign: unknown; ownerName: string | null };
type AppRow = { id: string; name: string; icon: string | null; color: string | null; icon_design: string | null; owner_name: string | null };
const APP_COLUMNS = `a.id, a.name, a.icon, a.color, a.icon_design, (select ${NAME("o")} from accounts o where a.owner_type = 'account' and o.id = a.owner_id) as owner_name`;
const toApp = (r: AppRow): ProfileApp => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, iconDesign: r.icon_design ? JSON.parse(r.icon_design) : null, ownerName: r.owner_name });

const toMe = (a: Account, url: string) => ({ ...a, picture: pictureUrl(url, a.picture) });

export const meRoutes = new Hono<AppEnv>();
meRoutes.use("*", requireAccount);

meRoutes.get("/", (c) => c.json(toMe(c.get("account"), c.req.url)));

meRoutes.patch("/", async (c) => {
  const account = c.get("account");
  const body = await parseJson(
    c.req.raw,
    z.object({ displayName: z.string().trim().min(1).max(80), about: z.string().trim().max(160).nullable(), showApps: z.boolean(), friendRequests: z.boolean() }).partial().strict(),
  );
  assertClean(body.displayName, body.about);
  const next: Account = { ...account, ...body, about: body.about === undefined ? account.about : body.about || null };
  await c.env.DB.prepare("update accounts set display_name = ?, about = ?, show_apps = ?, friend_requests = ? where id = ?")
    .bind(next.displayName, next.about, next.showApps === null ? null : Number(next.showApps), Number(next.friendRequests), account.id)
    .run();
  return c.json(toMe(next, c.req.url));
});

/** What kind of image these bytes are, whatever the request says. Only types a browser can't run anything from. */
function imageType(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const text = (from: number) => String.fromCharCode(...b.slice(from, from + 4));
  if (text(0) === "RIFF" && text(8) === "WEBP") return "image/webp";
  return null;
}

meRoutes.put("/picture", async (c) => {
  const account = c.get("account");
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_PICTURE) throw invalid("Pictures can be up to 200 KB. Shrink it first");
  const data = await c.req.arrayBuffer();
  if (data.byteLength > MAX_PICTURE) throw invalid("Pictures can be up to 200 KB. Shrink it first");
  const type = imageType(new Uint8Array(data));
  if (!type) throw invalid("Send a JPEG, PNG or WebP picture");
  const key = randomToken("");
  await c.env.DB.batch([
    c.env.DB.prepare("delete from pictures where account_id = ?").bind(account.id),
    c.env.DB.prepare("insert into pictures (key, account_id, type, data) values (?, ?, ?, ?)").bind(key, account.id, type, data),
    c.env.DB.prepare("update accounts set picture = ? where id = ?").bind(key, account.id),
  ]);
  return c.json(toMe({ ...account, picture: key }, c.req.url));
});

/** For good (account.ts). Asks for your email, and for a real sign-in rather than a CLI token. */
meRoutes.delete("/", async (c) => {
  if (c.get("via") === "cli") throw forbidden("Delete your account on the web or in the iPhone app");
  const { email } = await parseJson(c.req.raw, z.object({ email: z.string().max(320) }));
  if (email.trim().toLowerCase() !== c.get("account").email.toLowerCase()) throw invalid("That isn't the email you're signed in with");
  await deleteAccount(c.env, c.executionCtx, c.get("account").id);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.body(null, 204);
});

meRoutes.delete("/picture", async (c) => {
  await c.env.DB.batch(removePicture(c.env.DB, c.get("account").id));
  return c.json(toMe({ ...c.get("account"), picture: null }, c.req.url));
});

/** Your live apps, and whether each shows on your profile. `allowed` is false when its owner keeps it off everyone's. */
meRoutes.get("/apps", async (c) => {
  const { results } = await c.env.DB.prepare(
    `select ${APP_COLUMNS}, a.on_profiles, coalesce(m.on_profile, acc.show_apps, 0) as shown
     from app_members m join apps a on a.id = m.app_id join accounts acc on acc.id = m.account_id
     where m.account_id = ? and a.live_deployment_id is not null order by a.name collate nocase`,
  )
    .bind(c.get("account").id)
    .all<AppRow & { on_profiles: number; shown: number }>();
  return c.json({ apps: results.map((r) => ({ ...toApp(r), allowed: !!r.on_profiles, shown: !!r.shown })) });
});

meRoutes.patch("/apps/:appId", async (c) => {
  const { shown } = await parseJson(c.req.raw, z.object({ shown: z.boolean() }));
  const res = await c.env.DB.prepare("update app_members set on_profile = ? where app_id = ? and account_id = ?").bind(Number(shown), c.req.param("appId"), c.get("account").id).run();
  if (!res.meta.changes) throw notFound("No such app");
  return c.json({ shown });
});

/** Loaded by <img>, in the shells and inside apps, so it needs no sign-in: the address is the secret. */
export const pictureRoutes = new Hono<AppEnv>();
pictureRoutes.get("/:key", async (c) => {
  const row = await c.env.DB.prepare("select type, data from pictures where key = ?").bind(c.req.param("key")).first<{ type: string; data: number[] | ArrayBuffer }>();
  if (!row) throw notFound("No such picture");
  return new Response(new Uint8Array(row.data as ArrayBuffer), {
    headers: {
      "Content-Type": row.type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "cross-origin",
      // A day, not forever: a removed picture should stop showing.
      "Cache-Control": "public, max-age=86400",
    },
  });
});

/** Whether `me` can come across `other` in an app they're both in, as its people screen would show. */
async function findableInAnApp(db: D1Database, me: string, other: string) {
  const { results } = await db
    .prepare("select m.app_id, m.role from app_members m join app_members o on o.app_id = m.app_id and o.account_id = ? where m.account_id = ? limit 50")
    .bind(other, me)
    .all<{ app_id: string; role: Role }>();
  for (const r of results) {
    const manifest = await liveManifest(db, r.app_id);
    const rules = sharingOf(manifest);
    if (rules.groups === "spaces") {
      const together = await db
        .prepare("select 1 from spaces s join space_members m on m.space_id = s.id and m.account_id = ? join space_members o on o.space_id = s.id and o.account_id = ? where s.app_id = ?")
        .bind(me, other, r.app_id)
        .first();
      if (together) return true;
    } else if ((await peopleFor(db, { app: r.app_id, env: "prod", sub: me, role: r.role }, rules, manifest)).some((p) => p.id === other)) return true;
  }
  return false;
}

/** How `me` stands with someone they may see, or null if they can't: strangers, blocks and unknown ids look the same. */
export async function standing(db: D1Database, me: string, other: string): Promise<FriendStatus | null> {
  if (me === other) return "you";
  if (await isBlocked(db, me, other)) return null;
  if (await db.prepare("select 1 from accounts where id = ? and closed_at is not null").bind(other).first()) return null;
  const status = await friendStatus(db, me, other);
  if (status !== "none") return status;
  const [a, b] = me < other ? [me, other] : [other, me];
  if (await db.prepare("select 1 from connections where a = ? and b = ?").bind(a, b).first()) return "none";
  // Someone who invited you to an app: you can see who they are before answering.
  if (await db.prepare("select 1 from app_invitations where from_id = ? and to_id = ?").bind(other, me).first()) return "none";
  return (await findableInAnApp(db, me, other)) ? "none" : null;
}

export const NO_PROFILE = "You can't see that profile";

export const profileRoutes = new Hono<AppEnv>();
profileRoutes.use("*", requireAccount);

profileRoutes.get("/:id", async (c) => {
  const db = c.env.DB;
  const me = c.get("account").id;
  const id = c.req.param("id") === "me" ? me : c.req.param("id");
  const friend = await standing(db, me, id);
  if (!friend) throw notFound(NO_PROFILE);
  const p = (await db.prepare(`select ${NAME("accounts")} as name, about, picture, friend_requests from accounts where id = ?`).bind(id).first<{ name: string; about: string | null; picture: string | null; friend_requests: number }>())!;
  const close = friend === "you" || friend === "friends";
  const base = { id, name: p.name, picture: pictureUrl(c.req.url, p.picture), friend, canAsk: friend === "none" && !!p.friend_requests };
  if (!close) return c.json({ ...base, about: null, apps: null });
  const { results } = await db
    .prepare(
      `select ${APP_COLUMNS}, m.role, d.manifest, mine.role as mine, exists (select 1 from app_asks q where q.app_id = a.id and q.from_id = ?1 and q.to_id = ?2) as asked
       from app_members m join apps a on a.id = m.app_id join accounts acc on acc.id = m.account_id join deployments d on d.id = a.live_deployment_id
       left join app_members mine on mine.app_id = a.id and mine.account_id = ?1
       where m.account_id = ?2 and ${ON_PROFILE("a", "m", "acc")} order by a.name collate nocase`,
    )
    .bind(me, id)
    .all<AppRow & { role: Role; manifest: string | null; mine: Role | null; asked: number }>();
  return c.json({
    ...base,
    about: p.about,
    apps: results.map((r) => {
      const rules = sharingOf(r.manifest ? JSON.parse(r.manifest) : null);
      const shares = rules.groups !== "none" && (r.role !== "member" || rules.invite === "everyone");
      return {
        ...toApp(r),
        /** have: you have it too. ask: you can ask them for it. asked: you have. closed: they can't share it. */
        get: r.mine ? "have" : r.asked ? "asked" : shares ? "ask" : "closed",
      };
    }),
  });
});
