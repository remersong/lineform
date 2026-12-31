// How a person is shown, for the queries of every module that lists people. No routes here, so anything can import it.

/** SQL for a person's name, given the alias of their accounts row. */
export const NAME = (t: string) => `coalesce(nullif(trim(${t}.display_name), ''), substr(${t}.email, 1, instr(${t}.email, '@') - 1))`;
/** SQL: whether this person lets this app have their name and picture (ADR-046). Each argument is a column or "?". */
export const SHARES_NAME = (app: string, account: string) =>
  `(exists (select 1 from app_permissions ap where ap.app_id = ${app} and ap.account_id = ${account} and ap.permission = 'profile' and ap.allowed = 1)
    or exists (select 1 from app_members om where om.app_id = ${app} and om.account_id = ${account} and om.role = 'owner'))`;
/** SQL: whether `me` may be shown who this person is by Lineform's own screens (ADR-053): they share their name with this app, or the two know each other. */
export const SHOWS_NAME = (app: string, account: string, me: string) =>
  `(${account} = ${me} or ${SHARES_NAME(app, account)} or exists (select 1 from connections fr where fr.state = 'friends' and ((fr.a = ${me} and fr.b = ${account}) or (fr.b = ${me} and fr.a = ${account})))
    or exists (select 1 from app_connections ac where ac.app_id = ${app} and ((ac.a = ${me} and ac.b = ${account}) or (ac.b = ${me} and ac.a = ${account}))))`;
/** What apps see instead of the name of someone who doesn't share it with them. */
export const NAMELESS = "Someone";
export const nameSharedWith = async (db: D1Database, appId: string, accountId: string) =>
  !!(await db.prepare(`select ${SHARES_NAME("?1", "?2")} as yes`).bind(appId, accountId).first<{ yes: number }>())!.yes;

/** SQL: app `a` shows on the profile of the person whose membership is `m` and account is `acc`. */
export const ON_PROFILE = (a: string, m: string, acc: string) => `(${a}.on_profiles = 1 and ${a}.taken_down is null and ${a}.live_deployment_id is not null and coalesce(${m}.on_profile, ${acc}.show_apps, 0) = 1)`;

/** Pictures are public to anyone with the address, which is random and changes with the picture. */
export const pictureUrl = (requestUrl: string, key: string | null) => (key ? `${new URL(requestUrl).origin}/v1/pictures/${key}` : null);

export const removePicture = (db: D1Database, id: string) => [
  db.prepare("delete from pictures where account_id = ?").bind(id),
  db.prepare("update accounts set picture = null where id = ?").bind(id),
];
