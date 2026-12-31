import { createLineform } from "./client";
import { watchFit } from "./fit";

export { createLineform, LineformError, SDK_VERSION } from "./client";
export type { Condition, Doc, LastGuest, Lineform, Member, Page, Placement, Query } from "./client";
export type { ReminderRule, Role, Surface, Theme } from "@lineform/bridge";

/**
 * The app's connection to Lineform. Starts the handshake with the shell on import, so this module has side effects
 * (package.json marks it); apps import "@lineform/sdk" in main.tsx even if they never use it.
 */
export const lineform = createLineform();

watchFit();
