// Deleting your account (ADR-039): your apps go for everyone in them, and what you added to other people's apps goes too.
// Nothing is kept, so shells offer a copy of the apps first.
import type { Env } from "./env";
import { forgetFiles } from "./deployments";
import { leaveApp } from "./invitations";
import { leaveSpace } from "./spaces";

type Waiter = { waitUntil(p: Promise<unknown>): void };

export async function deleteAccount(env: Env, ctx: Waiter, id: string) {
  const db = env.DB;
  // Leaving first hands shared groups to someone else and tells the people still there.
  const { results: others } = await db.prepare("select app_id from app_members where account_id = ? and role != 'owner'").bind(id).all<{ app_id: string }>();
  for (const { app_id } of others) await leaveApp(env, ctx, app_id, id);
  // Groups nobody else is in, kept until now in case they came back.
  const { results: groups } = await db.prepare("select s.id, s.app_id from spaces s join space_members m on m.space_id = s.id where m.account_id = ?").bind(id).all<{ id: string; app_id: string }>();
  for (const g of groups) await leaveSpace(db, g.app_id, g.id, id);
  const { results: versions } = await db
    .prepare("select d.id from deployments d join apps a on a.id = d.app_id where a.owner_type = 'account' and a.owner_id = ?")
    .bind(id)
    .all<{ id: string }>();
  await db.batch([
    // Their things in other people's apps, with everything on them (comments on their photo).
    db
      .prepare(
        `with recursive gone (app_id, env, space_id, collection, id) as (
           select app_id, env, space_id, collection, id from documents where owner_id = ?
           union
           select d.app_id, d.env, d.space_id, d.collection, d.id from documents d
             join gone g on d.app_id = g.app_id and d.env = g.env and d.space_id = g.space_id and d.on_collection = g.collection and d.on_id = g.id
         )
         delete from documents where (app_id, env, space_id, collection, id) in (select app_id, env, space_id, collection, id from gone)`,
      )
      .bind(id),
    db.prepare("delete from apps where owner_type = 'account' and owner_id = ?").bind(id),
    // Versions and links between apps they made as an admin of someone else's app stay, as the app owner's.
    db.prepare("update deployments set created_by = (select owner_id from apps where apps.id = deployments.app_id) where created_by = ?").bind(id),
    db.prepare("update app_grants set created_by = (select owner_id from apps where apps.id = app_grants.provider_app_id) where created_by = ?").bind(id),
    db.prepare("delete from invites where created_by = ?").bind(id),
    db.prepare("delete from accounts where id = ?").bind(id),
  ]);
  ctx.waitUntil(forgetFiles(env.FILES, versions.map((v) => v.id)));
}
