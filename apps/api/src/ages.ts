// Who may open what (ADR-052). An app's rating comes from what its live version and its page (ADR-054) say is in it, or higher if a moderator raised it. How old
// someone is comes from the birth month they gave. Asked wherever an app opens or someone joins one; no routes here (my-age.ts).
import { ageRatingOf, contentLabels, MIN_AGE, type AgeRating, type Content, type Manifest } from "@lineform/contracts";
import type { Role } from "./env";
import { ApiError } from "./errors";

export const ADULT = "adult";

/** Full years since a birth month ('YYYY-MM'). They count as a year older once the whole month has passed, since we don't know the day. */
export function yearsSince(born: string, now = new Date()) {
  const [year, month] = born.split("-").map(Number) as [number, number];
  return Math.floor(((now.getUTCFullYear() - year) * 12 + (now.getUTCMonth() + 1 - month) - 1) / 12);
}

/** The highest rating someone may open. Null: we haven't asked how old they are. */
export function ageGroup(born: string | null, now?: Date): AgeRating | null {
  if (!born) return null;
  if (born === ADULT) return 18;
  const years = yearsSince(born, now);
  return years >= 18 ? 18 : years >= 16 ? 16 : MIN_AGE;
}

export type Blocked = "age_needed" | "too_young" | null;

/**
 * What keeps someone out. An app whose maker hasn't said what's in it stays closed to people we know are under 18, unless it's theirs.
 */
export function blocked(rating: AgeRating | null, role: Role | null, group: AgeRating | null): Blocked {
  if (rating === null) return role !== "owner" && group !== null && group < 18 ? "too_young" : null;
  if (rating === MIN_AGE) return null;
  return group === null ? "age_needed" : group < rating ? "too_young" : null;
}

/** What apps says about its rating besides the code: a moderator's floor, and what its makers ticked on its page. */
export type Said = { min_age: number | null; maker_contains: string | null };
/** What's in an app, from its code and its page together. No `contains`: neither says. */
export function contentOf(m: Manifest | null, app: Said): { contains?: Content[] } {
  const here = app.maker_contains === null ? null : (JSON.parse(app.maker_contains) as Content[]);
  return m?.contains || here ? { contains: [...new Set([...(m?.contains ?? []), ...(here ?? [])])] } : {};
}
export const ratingOf = (m: Manifest | null, app: Said) => ageRatingOf(contentOf(m, app), app.min_age);

type Rated = Said & { name: string; role: Role | null; born: string | null };
const read = (m: Manifest | string | null) => (typeof m === "string" ? (JSON.parse(m) as Manifest) : m);

export function standingWith(app: Omit<Rated, "name">, manifest: Manifest | string | null) {
  const m = read(manifest);
  const said = contentOf(m, app);
  const ageRating = ageRatingOf(said, app.min_age);
  // `raised`: a moderator set it above what the maker said
  return { ageRating, contains: contentLabels(said), raised: ageRating !== ageRatingOf(said), blocked: blocked(ageRating, app.role, ageGroup(app.born)) };
}

/** Stops here if this person can't open the app, saying why. */
export function assertOldEnough(app: Rated, manifest: Manifest | string | null) {
  const { ageRating, blocked: why } = standingWith(app, manifest);
  if (why === "age_needed") throw new ApiError(403, "age_needed", `${app.name} is for people ${ageRating} and over, and Lineform doesn't know your age yet. Update the Lineform app, or open Lineform on the web, and it will ask`);
  if (why === "too_young")
    throw new ApiError(403, "too_young", ageRating ? `${app.name} is for people ${ageRating} and over` : `${app.name} isn't open to people under 18, because its maker hasn't said what's in it yet`);
}

/** For someone who may not be in the app yet: an invite, or an invitation. */
export async function ratedFor(db: D1Database, appId: string, accountId: string) {
  const row = (await db
    .prepare(
      `select a.name, a.min_age, a.maker_contains, d.manifest, (select born from accounts where id = ?) as born, (select role from app_members where app_id = a.id and account_id = ?) as role
       from apps a left join deployments d on d.id = a.live_deployment_id where a.id = ?`,
    )
    .bind(accountId, accountId, appId)
    .first<Rated & { manifest: string | null }>())!;
  return { ...standingWith(row, row.manifest), assert: () => assertOldEnough(row, row.manifest) };
}
