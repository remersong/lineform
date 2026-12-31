// Who a person can see in an app (ADR-035): one answer for the shell's people screens, lineform.members(), library cards
// and who they may ask to connect.
import type { Manifest, SharingRules } from "@lineform/contracts";
import { blockedWith } from "./blocks";
import { connectionStatuses, type ConnectionStatus } from "./connections";
import { peopleSeen } from "./data";
import type { Role } from "./env";
import { NAMELESS, ON_PROFILE, pictureUrl, SHARES_NAME } from "./person";

export type Person = { id: string; name: string; role: string; isYou: boolean; connection: ConnectionStatus; mutual?: number; friend?: true; picture?: string | null; nameHidden?: true };
type Viewer = { app: string; env: "prod" | "preview"; sub: string; role: Role | "guest"; space?: string };
const MAX_SUGGESTIONS = 20;

/** People your connections are connected with: how many people in this app you have in common. The people in between aren't named. */
async function suggestions(db: D1Database, v: Viewer) {
  const { results } = await db
    .prepare(
      `with links as (select a as x, b as y from app_connections where app_id = ?1 union all select b, a from app_connections where app_id = ?1)
       select theirs.y as id, count(*) as mutual from links mine join links theirs on theirs.x = mine.y
       where mine.x = ?2 and theirs.y != ?2 and theirs.y not in (select y from links where x = ?2)
         and not exists (select 1 from connection_removals r where (r.account_id = ?2 and r.other_id = theirs.y) or (r.account_id = theirs.y and r.other_id = ?2))
       group by theirs.y order by mutual desc, theirs.y limit ${MAX_SUGGESTIONS}`,
    )
    .bind(v.app, v.sub)
    .all<{ id: string; mutual: number }>();
  return new Map(results.map((r) => [r.id, r.mutual]));
}

/** Your Lineform friends who have this app, and whether each shows it on their profile. */
async function friendsWithApp(db: D1Database, v: Viewer) {
  const { results } = await db
    .prepare(
      `select m.account_id as id, ${ON_PROFILE("a", "m", "acc")} as shown from connections c join app_members m on m.app_id = ?2 and m.account_id = case when c.a = ?1 then c.b else c.a end
       join apps a on a.id = m.app_id join accounts acc on acc.id = m.account_id
       where (c.a = ?1 or c.b = ?1) and c.state = 'friends'`,
    )
    .bind(v.sub, v.app)
    .all<{ id: string; shown: number }>();
  return new Map(results.map((r) => [r.id, !!r.shown]));
}

/**
 * Everyone in a group, or in an app where people can find each other. Elsewhere ("findPeople" in lineform.json, off in
 * connections apps): you, your connections and requests, whoever is behind things you can see, and suggestions if they're on.
 * People with a block between you are left out, except in your group.
 *
 * `friends` adds your Lineform friends who show this app on their profile, and marks friends (`friend`). Only the shell asks for it: apps don't learn
 * who anyone's friends are. `requestUrl` adds pictures.
 *
 * `forApp`: the answer goes to the app, so people who don't share their name with it are "Someone". The shell's own screens show the names of
 * your friends, of people you're connected with here and of those asking you to be. They're marked `nameHidden`, so the shell doesn't pass them on.
 */
export async function peopleFor(db: D1Database, v: Viewer, rules: SharingRules, manifest: Manifest | null, opts: { friends?: boolean; requestUrl?: string; forApp?: boolean } = {}): Promise<Person[]> {
  const { results } = await db
    .prepare(
      v.space
        ? `select m.account_id, a.display_name, a.email, a.picture, m.role, ${SHARES_NAME("?2", "m.account_id")} as shares from space_members m join accounts a on a.id = m.account_id
           where m.space_id = ?1 order by m.added_at`
        : `select m.account_id, a.display_name, a.email, a.picture, m.role, ${SHARES_NAME("?2", "m.account_id")} as shares from app_members m join accounts a on a.id = m.account_id
           where m.app_id = ?1 order by m.added_at`,
    )
    .bind(v.space ?? v.app, v.app)
    .all<{ account_id: string; display_name: string | null; email: string; picture: string | null; role: string; shares: number }>();
  const status = await connectionStatuses(db, v.sub, results.map((r) => r.account_id), v.app);
  const blocked = v.space ? new Set<string>() : await blockedWith(db, v.sub);
  const everyone = !!v.space || rules.find === "everyone";
  const mutual = !everyone && rules.find === "suggestions" ? await suggestions(db, v) : new Map<string, number>();
  const seen = everyone ? null : await peopleSeen(db, v, manifest);
  const friends = opts.friends ? await friendsWithApp(db, v) : null;
  if (seen && friends) for (const [id, shown] of friends) if (shown) seen.add(id);
  return results
    .filter((r) => !blocked.has(r.account_id) && (!seen || status[r.account_id] !== "none" || seen.has(r.account_id) || mutual.has(r.account_id)))
    .map((r) => ({ ...r, known: !!r.shares || (!opts.forApp && (r.account_id === v.sub || !!friends?.has(r.account_id) || status[r.account_id] === "connected" || status[r.account_id] === "incoming")) }))
    .map((r) => ({
      id: r.account_id,
      name: !r.known ? NAMELESS : r.display_name?.trim() || r.email.split("@")[0]!,
      ...(!opts.forApp && !r.shares && { nameHidden: true as const }),
      role: r.role,
      isYou: r.account_id === v.sub,
      ...(opts.requestUrl && { picture: pictureUrl(opts.requestUrl, r.known ? r.picture : null) }),
      connection: status[r.account_id]!,
      ...(friends?.has(r.account_id) && { friend: true as const }),
      ...(status[r.account_id] === "none" && mutual.has(r.account_id) && { mutual: mutual.get(r.account_id)! }),
    }));
}
