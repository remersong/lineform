// Versions in plain words. The API says "deployment", "source_only", "promote"; people see "version", "draft",
// "live", "previous version", "didn't build".
import type { App, Deployment } from "./api";

export type VersionKind = "live" | "draft" | "needs-build" | "previous" | "failed";

/**
 * "New" means newer than every version that was ever live, so a version you rolled back from is a previous
 * version, not a draft that keeps asking to be tried.
 */
export function versionKind(d: Deployment, all: Deployment[]): VersionKind {
  if (d.live) return "live";
  if (d.status === "failed") return "failed";
  const newestEverLive = Math.max(0, ...all.filter((x) => x.wasLive).map((x) => x.number));
  const isNew = d.number > newestEverLive;
  if (d.status === "source_only") return isNew ? "needs-build" : "failed"; // an old unbuilt version will never be used
  return isNew ? "draft" : "previous";
}

/** The version to go back to: the newest ready version older than the live one. */
export function previousVersion(deployments: Deployment[], liveNumber: number | null) {
  if (liveNumber === null) return undefined;
  return deployments.find((d) => d.status === "ready" && d.number < liveNumber);
}

/** A new version the owner hasn't acted on yet (drives "new version ready"). */
export const pendingVersion = (app: App) => app.pendingDeployment;

export const sourceLabel = (createdVia: string) => ({ mcp: "from an AI chat", cli: "from a computer", web: "from the web" })[createdVia] ?? "";

export function relativeTime(iso: string) {
  const seconds = (Date.now() - Date.parse(iso)) / 1000;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 86400 * 7) return `${Math.floor(seconds / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

// Recently opened apps, per browser (a convenience, so localStorage is fine; it may be unavailable).
const RECENTS_KEY = "lineform.recents";
export function recordOpened(appId: string) {
  try {
    const recents = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? "{}") as Record<string, number>;
    recents[appId] = Date.now();
    localStorage.setItem(RECENTS_KEY, JSON.stringify(recents));
  } catch {}
}
export function lastOpened(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(RECENTS_KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}
