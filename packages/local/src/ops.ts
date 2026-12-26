// Operations on a local app folder, shared by the CLI and the desktop app. They return structured results and throw
// typed errors; callers decide how to show them.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Snapshot } from "@euclid/builder";
import { diffSource, findConflictMarkers } from "@euclid/contracts";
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
  const builderDir = path.dirname(require.resolve("@euclid/builder/package.json"));
  const file = path.join(builderDir, "dist/snapshot.json");
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Snapshot;
  let snapshot: Snapshot | null = existsSync(file) ? read() : null;
  // The snapshot embeds the SDK's, UI kit's and card pieces' source. If any changed since it was made, apps would ship the old
  // one (and crash calling anything new), so rebuild it first.
  if (!snapshot || sdkChanged(snapshot, builderDir)) {
    try {
      execFileSync("pnpm", ["--filter", "@euclid/builder", "snapshot"], { cwd: builderDir, stdio: "ignore" });
      snapshot = read();
    } catch {
      throw new LocalError("Couldn't build the builder's dependency snapshot. Run `pnpm --filter @euclid/builder snapshot` to see why.");
    }
  }
  return snapshot;
}

function sdkChanged(snapshot: Snapshot, builderDir: string) {
  return ["sdk", "ui", "card", "server"].some((pkg) => {
    const src = path.resolve(builderDir, `../${pkg}/src`);
    if (!existsSync(src)) return false; // not in the monorepo
    const prefix = `../${pkg}/src/`;
    const onDisk = readdirSync(src).filter((f) => /\.tsx?$/.test(f));
    const inSnapshot = Object.keys(snapshot.files).filter((k) => k.startsWith(prefix));
    if (onDisk.length !== inSnapshot.length) return true;
    return onDisk.some((f) => snapshot.files[prefix + f] !== readFileSync(path.join(src, f), "utf8"));
  });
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
  | { pushed: true; deployment: Deployment; changed: number; rebuiltOnly: boolean; buildMs: number; bytes: number; promoted: boolean; warnings: string[] };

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

  const markers = findConflictMarkers(local);
  if (markers.length) throw new UnresolvedConflictsError(markers);

  // Build first: a broken build never becomes a deployment.
  step("Building");
  const started = Date.now();
  const result = await build(esbuild, loadSnapshot(), local, { runtime: true });
  if (!result.ok) throw new BuildFailedError(result.errors);
  const buildMs = Date.now() - started;

  // Same source can still build differently when Lineform's SDK or kit changed; only skip if the output is the same.
  let rebuiltOnly = false;
  if (base && !Object.keys(changes).length && !opts.force) {
    const same = base.files && base.files.length === result.filesJson.length && result.filesJson.every((f) => base.files!.some((b) => b.path === f.path && b.sha256 === f.sha256));
    if (same || !base.files) return { pushed: false, base };
    rebuiltOnly = true;
  }

  step("Uploading");
  let dep: Deployment;
  try {
    dep = await remote.api.post<Deployment>(`/v1/apps/${remote.appId}/deployments`, {
      ...(base && { baseDeploymentId: base.id }),
      files: changes,
      ...((opts.message || rebuiltOnly) && { message: opts.message ?? "Rebuilt with the latest Lineform SDK and kit" }),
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
    rebuiltOnly,
    buildMs,
    bytes: result.filesJson.reduce((n, f) => n + f.size, 0),
    promoted: !!opts.promote,
    warnings: result.warnings,
  };
}

/** Live preview on the phone: uploads a local build as this person's preview build (replacing the last one). */
export async function uploadDevBuild(api: Api, appId: string, files: Record<string, Uint8Array>, manifest: unknown) {
  const body = { manifest, files: Object.entries(files).map(([p, bytes]) => ({ path: p, base64: Buffer.from(bytes).toString("base64") })) };
  return api.request<{ build: number; updatedAt: string }>("PUT", `/v1/apps/${appId}/dev-build`, body);
}

/** Getting a version would overwrite files you changed; the caller asks before discarding them. */
export class LocalChangesError extends LocalError {
  constructor(
    readonly changes: FileChange[],
    readonly targetNumber: number,
  ) {
    super(
      `You have ${changes.length} changed file${changes.length === 1 ? "" : "s"} that getting version ${targetNumber} would overwrite: ` +
        changes.map((c) => c.path).join(", "),
    );
  }
}

export type PullResult = { target: Deployment; written: number; removed: number };

/**
 * Replaces the folder's app files with a version (ADR-022: no merging). Refuses if that would overwrite local
 * changes, unless `discardLocal`.
 */
export async function pull(project: Project, remote: Remote, opts: { number?: number; discardLocal?: boolean } = {}): Promise<PullResult> {
  const list = await remote.deployments();
  const target = opts.number ? list.find((d) => d.number === opts.number) : list[0];
  if (!target) throw new LocalError(opts.number ? `There's no version ${opts.number}` : "This app has no versions yet");
  const files = await remote.source(target.id);
  const local = collectSource(project.dir);
  if (!opts.discardLocal) {
    // What would be lost: differences from the folder's start version (or, with none recorded, from the target).
    const base = list.find((d) => d.id === project.config.baseDeploymentId);
    const ref = base ? await remote.source(base.id) : files;
    const diff = diffSource(local, ref);
    const changes = Object.entries(diff).map(([p, c]): FileChange => ({ path: p, kind: c === null ? "deleted" : p in ref ? "modified" : "added" }));
    if (changes.length && Object.keys(diffSource(local, files)).length) throw new LocalChangesError(changes, target.number);
  }
  let removed = 0;
  for (const p of Object.keys(local)) {
    if (!(p in files)) {
      rmSync(path.join(project.dir, p));
      removed++;
    }
  }
  writeSource(project.dir, files);
  project.config = { ...project.config, baseDeploymentId: target.id, baseNumber: target.number };
  saveProject(project.dir, project.config);
  return { target, written: Object.keys(files).length, removed };
}

/**
 * Builds a version that arrived as source only (from Claude, or the API) and uploads it, so it can be tried and made
 * live. A failing build is recorded on the version, like the web shell does.
 */
export async function buildVersion(remote: Remote, number: number) {
  const dep = (await remote.deployments()).find((d) => d.number === number);
  if (!dep) throw new LocalError(`There's no version ${number}`);
  if (dep.status !== "source_only") throw new LocalError(`Version ${number} is already ${dep.status === "ready" ? "built" : "marked as failed"}`);
  const result = await build(esbuild, loadSnapshot(), await remote.source(dep.id), { runtime: true });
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

/** Copies the template into a new folder, named for the app. */
function writeTemplate(target: string, name: string, slug: string, templateDir: string) {
  cpSync(templateDir, target, { recursive: true, filter: (src) => !/[/\\](node_modules|\.euclid)([/\\]|$)/.test(src) });
  const edit = (file: string, fn: (s: string) => string) => writeFileSync(path.join(target, file), fn(readFileSync(path.join(target, file), "utf8")));
  edit("euclid.json", (s) => JSON.stringify({ ...JSON.parse(s), name }, null, 2) + "\n");
  edit("package.json", (s) => JSON.stringify({ ...JSON.parse(s), name: `@euclid-apps/${slug}` }, null, 2) + "\n");
  edit("index.html", (s) => s.replace(/<title>.*<\/title>/, `<title>${name.replace(/[<&]/g, "")}</title>`));
}

/** Creates an app on Lineform and a folder for it from the template. */
export async function createProject(api: Api, name: string, dir?: string, templateDir = TEMPLATE_DIR): Promise<Project & { app: App }> {
  const target = path.resolve(dir ?? slugify(name));
  if (existsSync(target)) throw new LocalError(`${target} already exists`);
  const app = await api.post<App>("/v1/apps", { name });
  writeTemplate(target, name, app.slug, templateDir);
  const config: ProjectConfig = { appId: app.id, apiUrl: api.baseUrl };
  saveProject(target, config);
  return { dir: target, config, app };
}

/**
 * Puts an existing app into a new folder: its newest version, or the template if it has none yet (ADR-023).
 */
export async function downloadApp(api: Api, app: App, dir: string, templateDir = TEMPLATE_DIR): Promise<Project> {
  if (existsSync(dir)) throw new LocalError(`${dir} already exists`);
  const project: Project = { dir, config: { appId: app.id, apiUrl: api.baseUrl } };
  const remote = new Remote(api, app.id);
  if ((await remote.deployments()).length) {
    mkdirSync(dir, { recursive: true });
    saveProject(dir, project.config);
    await pull(project, remote, { discardLocal: true });
  } else {
    writeTemplate(dir, app.name, app.slug, templateDir);
    saveProject(dir, project.config);
  }
  return project;
}

/**
 * Links a folder you already have to an app (ADR-023). It's treated as starting from the newest version, so any
 * differences show up as changes you can upload, or discard by getting the newest version.
 */
export async function locateFolder(api: Api, appId: string, dir: string): Promise<Project> {
  try {
    const existing = JSON.parse(readFileSync(path.join(dir, ".euclid", "project.json"), "utf8")) as ProjectConfig;
    if (existing.appId !== appId) throw new LocalError("That folder belongs to a different app.");
  } catch (e) {
    if (e instanceof LocalError) throw e;
  }
  const newest = (await new Remote(api, appId).deployments())[0];
  const config: ProjectConfig = { appId, apiUrl: api.baseUrl, ...(newest && { baseDeploymentId: newest.id, baseNumber: newest.number }) };
  saveProject(dir, config);
  return { dir, config };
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
          include: ["src", "server"],
        },
        null,
        2,
      ) + "\n",
    );
  }
}
