// Operations on a local app folder, shared by the CLI and the desktop app. They return structured results and throw
// typed errors; callers decide how to show them.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Snapshot } from "@euclid/builder";
import { diffSource, findConflictMarkers, mergeSnapshots } from "@euclid/contracts";
import * as esbuild from "esbuild";
import { Api, ApiCallError, type App, type Deployment } from "./api";
import { LocalError, loadConfig, saveProject, type ProjectConfig } from "./config";
import { collectSource, writeSource } from "./source";

export type Project = { dir: string; config: ProjectConfig };

export const VIA: Record<string, string> = { mcp: "from Claude", cli: "from the CLI", web: "from the web" };

export const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../templates/react");

export class ConflictError extends LocalError {
  constructor(
    readonly base: Deployment,
    readonly latest: { number: number; createdVia: string; message: string | null },
  ) {
    super(
      `The app changed since you started from version ${base.number}: version ${latest.number} ` +
        `(${VIA[latest.createdVia] ?? latest.createdVia}${latest.message ? `: "${latest.message}"` : ""}) is newer.`,
    );
  }
}

export class BuildFailedError extends LocalError {
  constructor(readonly errors: string[]) {
    super(`Build failed:\n${errors.map((e) => `  ${e}`).join("\n")}`);
  }
}

export class UnresolvedConflictsError extends LocalError {
  constructor(readonly markers: string[]) {
    super(`Unresolved merge conflicts (fix the <<<<<<< sections first):\n${markers.map((m) => `  ${m}`).join("\n")}`);
  }
}

export function apiFor(apiUrl: string) {
  const config = loadConfig();
  if (!config.token) throw new LocalError("Not signed in. Run `euclid login --email <you>`, or sign in from the desktop app.");
  return new Api(apiUrl, config.token);
}

export function loadSnapshot(): Snapshot {
  const require = createRequire(import.meta.url);
  try {
    return JSON.parse(readFileSync(require.resolve("@euclid/builder/snapshot.json"), "utf8")) as Snapshot;
  } catch {
    throw new LocalError("The builder's dependency snapshot is missing. Run `pnpm --filter @euclid/builder snapshot`.");
  }
}

/** Reads deployments and sources, caching sources (they never change: deployments are immutable). */
export class Remote {
  private sources = new Map<string, Record<string, string>>();
  constructor(
    readonly api: Api,
    readonly appId: string,
  ) {}
  deployments() {
    return this.api.get<Deployment[]>(`/v1/apps/${this.appId}/deployments`);
  }
  async source(deploymentId: string) {
    if (!this.sources.has(deploymentId)) {
      this.sources.set(deploymentId, (await this.api.get<{ files: Record<string, string> }>(`/v1/deployments/${deploymentId}/source`)).files);
    }
    return this.sources.get(deploymentId)!;
  }
}

export type FileChange = { path: string; kind: "added" | "modified" | "deleted" };

export type Status = {
  deployments: Deployment[];
  base: Deployment | undefined;
  latest: Deployment | undefined;
  live: Deployment | undefined;
  /** The app has versions newer than the one this folder started from. */
  behind: boolean;
  changes: FileChange[];
};

export async function status(project: Project, remote: Remote): Promise<Status> {
  const deployments = await remote.deployments();
  const base = deployments.find((d) => d.id === project.config.baseDeploymentId);
  const latest = deployments[0];
  const baseFiles = base ? await remote.source(base.id) : {};
  const diff = diffSource(collectSource(project.dir), baseFiles);
  return {
    deployments,
    base,
    latest,
    live: deployments.find((d) => d.live),
    behind: !!base && !!latest && latest.id !== base.id,
    changes: Object.entries(diff).map(([p, c]) => ({ path: p, kind: c === null ? "deleted" : p in baseFiles ? "modified" : "added" })),
  };
}

export type PushResult =
  | { pushed: false; base: Deployment }
  | { pushed: true; deployment: Deployment; changed: number; buildMs: number; bytes: number; promoted: boolean };

export async function push(
  project: Project,
  remote: Remote,
  opts: { message?: string; force?: boolean; promote?: boolean; onStep?: (step: string) => void } = {},
): Promise<PushResult> {
  const step = opts.onStep ?? (() => {});
  const local = collectSource(project.dir);
  const list = await remote.deployments();
  // Changes are relative to the version this folder started from (ADR-019); a fresh folder starts from the newest.
  const base = list.find((d) => d.id === project.config.baseDeploymentId) ?? (project.config.baseDeploymentId ? undefined : list[0]);
  if (project.config.baseDeploymentId && !base) throw new LocalError("This folder's start version no longer exists. Pull with force to reset it.");
  const changes = diffSource(local, base ? await remote.source(base.id) : {});
  if (base && !Object.keys(changes).length && !opts.force) return { pushed: false, base };

  const markers = findConflictMarkers(local);
  if (markers.length) throw new UnresolvedConflictsError(markers);

  // Build first: a broken build never becomes a deployment.
  step("Building");
  const started = Date.now();
  const result = await build(esbuild, loadSnapshot(), local);
  if (!result.ok) throw new BuildFailedError(result.errors);
  const buildMs = Date.now() - started;

  step("Uploading");
  let dep: Deployment;
  try {
    dep = await remote.api.post<Deployment>(`/v1/apps/${remote.appId}/deployments`, {
      ...(base && { baseDeploymentId: base.id }),
      files: changes,
      ...(opts.message && { message: opts.message }),
      ...(opts.force && { force: true }),
    });
  } catch (e) {
    if (e instanceof ApiCallError && e.status === 409) throw new ConflictError(base!, e.body.latest as ConflictError["latest"]);
    throw e;
  }
  for (const f of result.filesJson) {
    await remote.api.request("PUT", `/v1/deployments/${dep.id}/bundle/files/${f.path}`, undefined, result.files[f.path] as Uint8Array<ArrayBuffer>);
  }
  await remote.api.post(`/v1/deployments/${dep.id}/bundle/complete`, { files: result.filesJson });
  project.config = { ...project.config, baseDeploymentId: dep.id, baseNumber: dep.number };
  saveProject(project.dir, project.config);

  if (opts.promote) {
    step("Making it live");
    await remote.api.post(`/v1/apps/${remote.appId}/promote`, { deploymentId: dep.id });
  }
  return {
    pushed: true,
    deployment: dep,
    changed: Object.keys(changes).length,
    buildMs,
    bytes: result.filesJson.reduce((n, f) => n + f.size, 0),
    promoted: !!opts.promote,
  };
}

export class NoBaseError extends LocalError {}

export type PullResult = { target: Deployment; updated: string[]; keptLocal: string[]; conflicts: { path: string; reason: string }[]; replaced: boolean };

/** Brings a version into the folder: a three-way merge with your changes, or a plain replace with `force`. */
export async function pull(project: Project, remote: Remote, opts: { number?: number; force?: boolean } = {}): Promise<PullResult> {
  const list = await remote.deployments();
  const target = opts.number ? list.find((d) => d.number === opts.number) : list[0];
  if (!target) throw new LocalError(opts.number ? `There's no version ${opts.number}` : "This app has no versions yet");
  const theirs = await remote.source(target.id);
  const local = collectSource(project.dir);
  const baseDep = list.find((d) => d.id === project.config.baseDeploymentId);

  let files = theirs;
  let merged: ReturnType<typeof mergeSnapshots> = { files: theirs, updated: [], keptLocal: [], conflicts: [] };
  if (!opts.force) {
    if (!baseDep && Object.keys(local).length && Object.keys(diffSource(local, theirs)).length) {
      throw new NoBaseError(`This folder has no recorded start version, so changes can't be merged safely. Pull with force to replace its files with version ${target.number}.`);
    }
    merged = mergeSnapshots(baseDep ? await remote.source(baseDep.id) : theirs, local, theirs, `version ${target.number}`);
    files = merged.files;
  }
  for (const p of Object.keys(local)) if (!(p in files)) rmSync(path.join(project.dir, p));
  writeSource(project.dir, files);
  project.config = { ...project.config, baseDeploymentId: target.id, baseNumber: target.number };
  saveProject(project.dir, project.config);
  return { target, updated: merged.updated, keptLocal: merged.keptLocal, conflicts: merged.conflicts, replaced: !!opts.force };
}

/**
 * Builds a version that arrived as source only (from Claude, or the API) and uploads it, so it can be tried and made
 * live. A failing build is recorded on the version, like the web shell does.
 */
export async function buildVersion(remote: Remote, number: number) {
  const dep = (await remote.deployments()).find((d) => d.number === number);
  if (!dep) throw new LocalError(`There's no version ${number}`);
  if (dep.status !== "source_only") throw new LocalError(`Version ${number} is already ${dep.status === "ready" ? "built" : "marked as failed"}`);
  const result = await build(esbuild, loadSnapshot(), await remote.source(dep.id));
  if (!result.ok) {
    await remote.api.post(`/v1/deployments/${dep.id}/bundle/fail`, { buildLog: result.errors.join("\n") });
    throw new BuildFailedError(result.errors);
  }
  for (const f of result.filesJson) {
    await remote.api.request("PUT", `/v1/deployments/${dep.id}/bundle/files/${f.path}`, undefined, result.files[f.path] as Uint8Array<ArrayBuffer>);
  }
  await remote.api.post(`/v1/deployments/${dep.id}/bundle/complete`, { files: result.filesJson });
  return dep;
}

export async function promote(remote: Remote, number?: number) {
  const list = await remote.deployments();
  const dep = number ? list.find((d) => d.number === number) : list.find((d) => d.status === "ready");
  if (!dep) throw new LocalError(number ? `There's no version ${number}` : "No version is ready to go live");
  await remote.api.post(`/v1/apps/${remote.appId}/promote`, { deploymentId: dep.id });
  return dep;
}

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "app";

/** Creates an app on Euclid and a folder for it from the template. */
export async function createProject(api: Api, name: string, dir?: string, templateDir = TEMPLATE_DIR): Promise<Project & { app: App }> {
  const target = path.resolve(dir ?? slugify(name));
  if (existsSync(target)) throw new LocalError(`${target} already exists`);
  const app = await api.post<App>("/v1/apps", { name });
  cpSync(templateDir, target, { recursive: true, filter: (src) => !/[/\\](node_modules|\.euclid)([/\\]|$)/.test(src) });
  const edit = (file: string, fn: (s: string) => string) => writeFileSync(path.join(target, file), fn(readFileSync(path.join(target, file), "utf8")));
  edit("euclid.json", (s) => JSON.stringify({ ...JSON.parse(s), name }, null, 2) + "\n");
  edit("package.json", (s) => JSON.stringify({ ...JSON.parse(s), name: `@euclid-apps/${app.slug}` }, null, 2) + "\n");
  edit("index.html", (s) => s.replace(/<title>.*<\/title>/, `<title>${name.replace(/[<&]/g, "")}</title>`));
  const config: ProjectConfig = { appId: app.id, apiUrl: api.baseUrl };
  saveProject(target, config);
  return { dir: target, config, app };
}

/**
 * ADR-021: editor support without published packages. Writes the SDK and React type definitions into
 * .euclid/types/node_modules and, if the folder has no tsconfig.json, one that resolves imports there.
 */
export function writeTypeDefinitions(dir: string, types: Record<string, string>) {
  const root = path.join(dir, ".euclid", "types");
  rmSync(root, { recursive: true, force: true });
  for (const [uri, content] of Object.entries(types)) {
    const file = path.join(root, uri.replace(/^file:\/\/\//, ""));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  // Keep a working tsconfig; replace one that's missing or extends a file that isn't there (the template's extends
  // this repo's base config, which a folder elsewhere on disk can't see).
  const tsconfig = path.join(dir, "tsconfig.json");
  let usable = false;
  try {
    const { extends: parent } = JSON.parse(readFileSync(tsconfig, "utf8")) as { extends?: string };
    usable = !parent || existsSync(path.resolve(dir, parent));
  } catch {}
  if (!usable) {
    writeFileSync(
      tsconfig,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ESNext",
            moduleResolution: "Bundler",
            jsx: "react-jsx",
            strict: true,
            skipLibCheck: true,
            noEmit: true,
            lib: ["ES2022", "DOM", "DOM.Iterable"],
            typeRoots: [".euclid/types/node_modules/@types"],
            paths: { "*": [".euclid/types/node_modules/*", ".euclid/types/node_modules/@types/*"] },
          },
          include: ["src"],
        },
        null,
        2,
      ) + "\n",
    );
  }
}
