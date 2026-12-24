import { createEuclid } from "./client";

export { createEuclid, EuclidError, SDK_VERSION } from "./client";
export type { Condition, Doc, Euclid, Page, Query } from "./client";
export type { ReminderRule, Role, Surface, Theme } from "@euclid/bridge";

/** The app's connection to Euclid. Starts the handshake with the shell on import. */
export const euclid = createEuclid();
