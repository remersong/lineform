// Whether a guest is still welcome (ADR-047). No routes here, so the data module and live updates can import it.
import type { AppTokenClaims } from "./tokens";

/** Guests' ids can't be mistaken for accounts', which are plain UUIDs. */
export const GUEST_ID = /^gst_[0-9a-f-]{36}$/;
export const newGuestId = () => `gst_${crypto.randomUUID()}`;

/** SQL: session `s`, of guest `g`, by link `l`, to app `a`, still counts. Takes the time now, twice. */
export const GUEST_FROM = "guest_sessions s join app_guests g on g.id = s.guest_id join guest_links l on l.id = s.link_id join apps a on a.id = l.app_id";
export const GUEST_VALID = "s.expires_at > ? and (l.expires_at is null or l.expires_at > ?) and g.removed_at is null and a.taken_down is null";

/** Asked on every call a guest makes, so turning off a link or removing someone works at once instead of when their token runs out. */
export async function guestIn(db: D1Database, claims: AppTokenClaims) {
  const now = new Date().toISOString();
  return !!(await db.prepare(`select 1 from ${GUEST_FROM} where s.id = ? and g.id = ? and l.app_id = ? and ${GUEST_VALID}`).bind(claims.gs ?? "", claims.sub, claims.app, now, now).first());
}
