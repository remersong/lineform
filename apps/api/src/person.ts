// How a person is shown, for the queries of every module that lists people. No routes here, so anything can import it.

/** SQL for a person's name, given the alias of their accounts row. */
export const NAME = (t: string) => `coalesce(nullif(trim(${t}.display_name), ''), substr(${t}.email, 1, instr(${t}.email, '@') - 1))`;
/** SQL: app `a` shows on the profile of the person whose membership is `m` and account is `acc`. */
export const ON_PROFILE = (a: string, m: string, acc: string) => `(${a}.on_profiles = 1 and ${a}.live_deployment_id is not null and coalesce(${m}.on_profile, ${acc}.show_apps, 0) = 1)`;

/** Pictures are public to anyone with the address, which is random and changes with the picture. */
export const pictureUrl = (requestUrl: string, key: string | null) => (key ? `${new URL(requestUrl).origin}/v1/pictures/${key}` : null);

export const removePicture = (db: D1Database, id: string) => [
  db.prepare("delete from pictures where account_id = ?").bind(id),
  db.prepare("update accounts set picture = null where id = ?").bind(id),
];
