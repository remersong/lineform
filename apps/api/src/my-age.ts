// Saying when you were born (ADR-052): asked once, after signing in. Mounted at /v1/me/age.
import { MIN_AGE } from "@lineform/contracts";
import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import { z } from "zod";
import { deleteAccount } from "./account";
import { ADULT, ageGroup, yearsSince } from "./ages";
import { requireAccount, SESSION_COOKIE } from "./auth";
import type { AppEnv, Env } from "./env";
import { conflict, forbidden, invalid, parseJson } from "./errors";
import { closeAccount } from "./reports";

/** How long an account of someone under 13 waits before it's deleted, in case they picked the wrong year. */
const WAIT_DAYS = 14;

export const myAgeRoutes = new Hono<AppEnv>();

/**
 * One answer, so nobody can try another year when an app won't open; a moderator can let them answer again. Under 13, the account closes.
 */
myAgeRoutes.post("/", requireAccount, async (c) => {
  if (c.get("via") === "cli") throw forbidden("Say when you were born on the web or in the iPhone app");
  const { born } = await parseJson(c.req.raw, z.object({ born: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "born is a year and month, like 1990-05") }).strict());
  const years = yearsSince(born);
  if (years < -1 || Number(born.slice(0, 4)) < 1900) throw invalid("Check the year");
  const me = c.get("account");
  if (me.ageGroup !== null) throw conflict("You've already answered this. If it's wrong, write to us at the address on the Terms page");
  if (years < MIN_AGE) {
    await closeAccount(c.env, me.id, "age"); // and the month isn't kept
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ open: false });
  }
  const keep = years >= 18 ? ADULT : born;
  await c.env.DB.prepare("update accounts set born = ? where id = ? and born is null").bind(keep, me.id).run();
  return c.json({ open: true, ageGroup: ageGroup(keep) });
});

/** Daily: forgets the birth month of people who turned 18, and deletes accounts closed because someone was under 13. */
export async function tidyAges(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }, now = new Date()) {
  const { results: teens } = await env.DB.prepare("select id, born from accounts where born is not null and born != ? and born <= ?")
    .bind(ADULT, `${now.getUTCFullYear() - 18}-12`)
    .all<{ id: string; born: string }>();
  for (const t of teens) if (ageGroup(t.born, now) === 18) await env.DB.prepare("update accounts set born = ? where id = ?").bind(ADULT, t.id).run();
  const { results } = await env.DB.prepare("select id from accounts where closed_for = 'age' and closed_at < ?")
    .bind(new Date(now.getTime() - WAIT_DAYS * 86400_000).toISOString())
    .all<{ id: string }>();
  for (const { id } of results) await deleteAccount(env, ctx, id);
}
