// What each person lets each app have (ADR-046): their name and picture, and on their devices their location and reminders. The
// shell asks; the API keeps the answers and leaves out what wasn't allowed. An app's owner made it, so their name is never asked about.
import { Hono } from "hono";
import { z } from "zod";
import { appForMember } from "./apps";
import { requireAccount } from "./auth";
import type { AppEnv, Role } from "./env";
import { parseJson } from "./errors";
import { notifyPeople } from "./live";
import { nameSharedWith } from "./person";
import { nameOwnSpace, spacesOf } from "./spaces";

const PERMISSIONS = ["profile", "location", "reminders"] as const;
/** null: not asked yet. */
export type Permissions = Record<(typeof PERMISSIONS)[number], boolean | null>;

export async function permissionsOf(db: D1Database, app: { id: string; role: Role }, accountId: string): Promise<Permissions> {
  const { results } = await db
    .prepare("select permission, allowed from app_permissions where app_id = ? and account_id = ? and asked = 1")
    .bind(app.id, accountId)
    .all<{ permission: keyof Permissions; allowed: number }>();
  const answers = Object.fromEntries(results.map((r) => [r.permission, !!r.allowed]));
  return { profile: app.role === "owner" ? true : (answers.profile ?? null), location: answers.location ?? null, reminders: answers.reminders ?? null };
}

export const permissionRoutes = new Hono<AppEnv>();

permissionRoutes.get("/:appId/permissions", requireAccount, async (c) => {
  const me = c.get("account").id;
  return c.json(await permissionsOf(c.env.DB, await appForMember(c.env.DB, c.req.param("appId"), me), me));
});

permissionRoutes.patch("/:appId/permissions", requireAccount, async (c) => {
  const db = c.env.DB;
  const me = c.get("account").id;
  const app = await appForMember(db, c.req.param("appId"), me);
  const body = await parseJson(c.req.raw, z.object({ profile: z.boolean(), location: z.boolean(), reminders: z.boolean() }).partial().strict());
  const answers = PERMISSIONS.filter((p) => body[p] !== undefined && !(p === "profile" && app.role === "owner"));
  if (answers.length) {
    await db.batch(
      answers.map((p) =>
        db
          .prepare(
            `insert into app_permissions (app_id, account_id, permission, allowed) values (?, ?, ?, ?)
             on conflict (app_id, account_id, permission) do update set allowed = excluded.allowed, asked = 1, updated_at = excluded.updated_at`,
          )
          .bind(app.id, me, p, body[p] ? 1 : 0),
      ),
    );
  }
  if (answers.includes("profile")) {
    // Their own group was named before they answered.
    await nameOwnSpace(db, app.id, me);
    const spaces = await spacesOf(db, app.id, me);
    for (const space of [null, ...spaces.map((s) => s.id)]) c.executionCtx.waitUntil(notifyPeople(c.env, app.id, space));
  }
  return c.json(await permissionsOf(db, app, me));
});

/** Who the app is told is using it. */
export async function userFor(db: D1Database, appId: string, account: { id: string; displayName: string | null }, picture: string | null) {
  const shared = await nameSharedWith(db, appId, account.id);
  return { id: account.id, displayName: shared ? account.displayName : null, picture: shared ? picture : null };
}
