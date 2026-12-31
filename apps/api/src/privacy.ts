// Privacy in shared apps (ADR-053, docs/data-privacy.md): a version's rules, whether people agreed to them, and what the people who run an
// app did with it. Who sees an item is decided in data.ts.
import { privacyOf, SERVER_FILE, widened, type Manifest } from "@lineform/contracts";
import { ApiError } from "./errors";
import { NAME, NAMELESS, SHARES_NAME } from "./person";
import type { Role } from "./env";

/** The columns `versionRules` needs, from a deployments row. */
export const RULE_COLUMNS = (d: string) =>
  `${d}.manifest, ${d}.asks_server_reads as asks, exists (select 1 from json_each(${d}.files_json) f where json_extract(f.value, '$.path') = '${SERVER_FILE}') as has_server`;
export type RuleRow = { manifest: string | null; asks: number; has_server: number };
export type Version = { manifest: Manifest | null; server: boolean };

/** A version's lineform.json as it counts. Servers from before ADR-053 read everything without saying so, so it's said for them. */
export function versionRules(r: RuleRow): Version {
  const manifest = r.manifest ? (JSON.parse(r.manifest) as Manifest) : null;
  if (manifest && r.has_server && !r.asks) for (const c of Object.values(manifest.collections)) if (!c.on) c.serverReads = true;
  return { manifest, server: !!r.has_server };
}

export async function liveVersion(db: D1Database, appId: string): Promise<Version> {
  const row = await db.prepare(`select ${RULE_COLUMNS("d")} from apps a join deployments d on d.id = a.live_deployment_id where a.id = ?`).bind(appId).first<RuleRow>();
  return row ? versionRules(row) : { manifest: null, server: false };
}
export const privacyIn = async (db: D1Database, appId: string) => {
  const v = await liveVersion(db, appId);
  return privacyOf(v.manifest, v.server);
};

// --- Agreeing to a version that shows more (a new member agrees by joining: a trigger notes the version, migration 0026) ---

/** What the live version could show to more people than the one this person agreed to. Empty: nothing to ask, and it's noted as agreed. */
export async function toAgree(db: D1Database, app: { id: string; role: Role }, accountId: string, deploymentId: string): Promise<string[]> {
  if (app.role === "owner") return [];
  const before = await db
    .prepare(`select d.id, ${RULE_COLUMNS("d")} from app_members m join deployments d on d.id = m.agreed_deployment_id where m.app_id = ? and m.account_id = ?`)
    .bind(app.id, accountId)
    .first<RuleRow & { id: string }>();
  if (before?.id === deploymentId) return [];
  const now = await db.prepare(`select ${RULE_COLUMNS("d")} from deployments d where d.id = ?`).bind(deploymentId).first<RuleRow>();
  const changes = before && now ? widened(versionRules(before), versionRules(now)) : [];
  if (!changes.length) await agree(db, app.id, accountId, deploymentId);
  return changes;
}
export const agree = (db: D1Database, appId: string, accountId: string, deploymentId: string) =>
  db.prepare("update app_members set agreed_deployment_id = ? where app_id = ? and account_id = ?").bind(deploymentId, appId, accountId).run();

/** Stops here if the live version shows more than this person agreed to. */
export async function assertAgreed(db: D1Database, app: { id: string; name: string; role: Role }, accountId: string, deploymentId: string) {
  const changes = await toAgree(db, app, accountId, deploymentId);
  if (changes.length) throw new ApiError(409, "privacy_changed", `${app.name} changed who can see what you add. Update the Lineform app, or open Lineform on the web, to see what changed`, changes, { deploymentId });
}

// --- What the people who run an app did with it: everyone in it can see this ---

export type Did = "live" | "admin" | "not_admin" | "removed" | "download" | "secret";
const KEEP = 200;
export const noteActivity = (db: D1Database, appId: string, accountId: string, kind: Did, detail: string | null = null) => [
  db.prepare("insert into app_activity (app_id, account_id, kind, detail) values (?, ?, ?, ?)").bind(appId, accountId, kind, detail),
  db.prepare("delete from app_activity where app_id = ?1 and id <= (select id from app_activity where app_id = ?1 order by id desc limit 1 offset ?2)").bind(appId, KEEP),
];
export async function activityIn(db: D1Database, appId: string, me: string) {
  const { results } = await db
    .prepare(
      `select v.id, v.kind, v.detail, v.created_at as at, v.account_id as who, ${NAME("p")} as name, ${SHARES_NAME("v.app_id", "v.account_id")} as shares
       from app_activity v left join accounts p on p.id = v.account_id where v.app_id = ? order by v.id desc limit 100`,
    )
    .bind(appId)
    .all<{ id: number; kind: Did; detail: string | null; at: string; who: string | null; name: string | null; shares: number }>();
  return results.map((r) => ({ id: r.id, kind: r.kind, detail: r.detail, at: r.at, by: r.who === me ? "You" : r.shares && r.name ? r.name : NAMELESS }));
}
