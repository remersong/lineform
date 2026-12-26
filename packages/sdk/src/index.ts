import { createEuclid } from "./client";
import { watchFit } from "./fit";

export { createEuclid, EuclidError, SDK_VERSION } from "./client";
export type { Condition, Doc, Euclid, Member, Page, Placement, Query } from "./client";
export type { ReminderRule, Role, Surface, Theme } from "@euclid/bridge";

/**
 * The app's connection to Lineform. Starts the handshake with the shell on import, so this module has side effects
 * (package.json marks it); apps import "@euclid/sdk" in main.tsx even if they never use it.
 */
export const euclid = createEuclid();

watchFit();
