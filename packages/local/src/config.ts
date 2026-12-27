import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/** What to type to run the tool: the downloaded helper is built with its own (packages/cli/scripts/build-helper.mjs). */
export const COMMAND = process.env.LINEFORM_COMMAND ?? "lineform";

/** An error meant for people: the message says what happened and what to do. */
export class LocalError extends Error {}

// Global: ~/.config/lineform/config.json. Env vars win, for scripts and CI.
export const CONFIG_DIR = path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "lineform");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

export type GlobalConfig = { apiUrl?: string; token?: string; email?: string };

export function loadConfig(): GlobalConfig {
  const file = existsSync(CONFIG_PATH) ? (JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as GlobalConfig) : {};
  return {
    ...file,
    ...(process.env.LINEFORM_API_URL && { apiUrl: process.env.LINEFORM_API_URL }),
    ...(process.env.LINEFORM_TOKEN && { token: process.env.LINEFORM_TOKEN }),
  };
}

export function saveConfig(config: GlobalConfig) {
  mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}

// Per project: .lineform/project.json, found by walking up from the current directory.
/** baseDeploymentId: the version this folder started from (ADR-019), set by deploy and pull. */
export type ProjectConfig = { appId: string; apiUrl: string; baseDeploymentId?: string; baseNumber?: number };

export function findProject(from = process.cwd()): { dir: string; config: ProjectConfig } {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, ".lineform", "project.json");
    if (existsSync(file)) return { dir, config: JSON.parse(readFileSync(file, "utf8")) as ProjectConfig };
    if (dir === path.dirname(dir)) throw new LocalError(COMMAND === "lineform" ? "Not in a Lineform project. Run `lineform create <name>` or `lineform link <app>`." : `This folder isn't a Lineform app. Make one with: ${COMMAND} new "App name"`);
  }
}

export function saveProject(dir: string, config: ProjectConfig) {
  mkdirSync(path.join(dir, ".lineform"), { recursive: true });
  writeFileSync(path.join(dir, ".lineform", "project.json"), JSON.stringify(config, null, 2) + "\n");
}
