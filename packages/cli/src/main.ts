import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { hostname } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build, type Snapshot } from "@euclid/builder";
import * as esbuild from "esbuild";
import { Api, type App, type Deployment } from "./api";
import { CliError, findProject, loadConfig, saveConfig, saveProject } from "./config";
import { collectSource, diffSource, writeSource } from "./source";

const DEFAULT_API = "http://localhost:8787";
const here = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_DIR = path.resolve(here, "../../../templates/react");

const HELP = `euclid: build and deploy Euclid apps

  euclid login --email <you@example.com> [--api <url>]   sign in (dev login until Google sign-in ships)
  euclid whoami
  euclid create <name> [--dir <path>]                     new app from the template
  euclid link <app id or slug>                            link this folder to an existing app
  euclid deploy [-m <message>] [--promote] [--force]      build locally, upload a preview
  euclid promote [<number>]                               make a deployment live (default: latest ready)
  euclid deployments                                      list deployments
  euclid pull [<number>]                                  write a deployment's source into this folder
`;

function signedInApi() {
  const config = loadConfig();
  if (!config.token) throw new CliError("Not signed in. Run `euclid login --email <you>`.");
  return new Api(config.apiUrl ?? DEFAULT_API, config.token);
}

function projectApi() {
  const project = findProject();
  const config = loadConfig();
  if (!config.token) throw new CliError("Not signed in. Run `euclid login --email <you>`.");
  return { project, api: new Api(project.config.apiUrl, config.token) };
}

function loadSnapshot(): Snapshot {
  const require = createRequire(import.meta.url);
  try {
    return JSON.parse(readFileSync(require.resolve("@euclid/builder/snapshot.json"), "utf8")) as Snapshot;
  } catch {
    throw new CliError("The builder's dependency snapshot is missing. Run `pnpm --filter @euclid/builder snapshot`.");
  }
}

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "app";

async function deployments(api: Api, appId: string) {
  return api.get<Deployment[]>(`/v1/apps/${appId}/deployments`);
}

function pick(list: Deployment[], number: string | undefined, predicate: (d: Deployment) => boolean = () => true) {
  const dep = number ? list.find((d) => d.number === Number(number)) : list.find(predicate);
  if (!dep) throw new CliError(number ? `No deployment #${number}` : "No matching deployment");
  return dep;
}

const commands: Record<string, (args: string[]) => Promise<void>> = {
  async login(args) {
    const { values } = parseArgs({ args, options: { email: { type: "string" }, api: { type: "string" } } });
    if (!values.email) throw new CliError("Usage: euclid login --email <you@example.com> [--api <url>]");
    const apiUrl = (values.api ?? loadConfig().apiUrl ?? DEFAULT_API).replace(/\/$/, "");
    const anon = new Api(apiUrl);
    const session = await anon.post<{ token: string }>("/v1/auth/dev-login", { email: values.email, surface: "cli" }).catch((e) => {
      throw new CliError(`${(e as Error).message}\n(Dev login only works on a local API with DEV_AUTH=1.)`);
    });
    const { token } = await new Api(apiUrl, session.token).post<{ token: string }>("/v1/tokens", { label: `CLI on ${hostname()}` });
    saveConfig({ apiUrl, token, email: values.email });
    console.log(`Signed in as ${values.email} on ${apiUrl}`);
  },

  async whoami() {
    const me = await signedInApi().get<{ email: string; id: string }>("/v1/me");
    console.log(`${me.email} (${me.id}) on ${loadConfig().apiUrl ?? DEFAULT_API}`);
  },

  async create(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { dir: { type: "string" } } });
    const name = positionals.join(" ").trim();
    if (!name) throw new CliError("Usage: euclid create <name> [--dir <path>]");
    const dir = path.resolve(values.dir ?? slugify(name));
    if (existsSync(dir)) throw new CliError(`${dir} already exists`);

    const api = signedInApi();
    const app = await api.post<App>("/v1/apps", { name });
    cpSync(TEMPLATE_DIR, dir, { recursive: true, filter: (src) => !/[/\\](node_modules|\.euclid)([/\\]|$)/.test(src) });
    const manifestPath = path.join(dir, "euclid.json");
    writeFileSync(manifestPath, JSON.stringify({ ...JSON.parse(readFileSync(manifestPath, "utf8")), name }, null, 2) + "\n");
    const pkgPath = path.join(dir, "package.json");
    writeFileSync(pkgPath, JSON.stringify({ ...JSON.parse(readFileSync(pkgPath, "utf8")), name: `@euclid-apps/${app.slug}` }, null, 2) + "\n");
    const htmlPath = path.join(dir, "index.html");
    writeFileSync(htmlPath, readFileSync(htmlPath, "utf8").replace(/<title>.*<\/title>/, `<title>${name.replace(/[<&]/g, "")}</title>`));
    saveProject(dir, { appId: app.id, apiUrl: api.baseUrl });
    console.log(`Created "${name}" (${app.slug}) in ${path.relative(process.cwd(), dir) || "."}`);
    console.log("Next: run `pnpm install` in the repo, then `euclid deploy --promote` from the app folder.");
  },

  async link(args) {
    const target = args[0];
    if (!target) throw new CliError("Usage: euclid link <app id or slug>");
    const api = signedInApi();
    const { owned, shared } = await api.get<{ owned: App[]; shared: App[] }>("/v1/apps");
    const app = [...owned, ...shared].find((a) => a.id === target || a.slug === target);
    if (!app) throw new CliError(`No app "${target}" on this account`);
    saveProject(process.cwd(), { appId: app.id, apiUrl: api.baseUrl });
    console.log(`Linked this folder to "${app.name}" (${app.slug})`);
  },

  async deploy(args) {
    const { values } = parseArgs({
      args,
      options: { message: { type: "string", short: "m" }, promote: { type: "boolean" }, force: { type: "boolean" } },
    });
    const { project, api } = projectApi();
    const appId = project.config.appId;
    const local = collectSource(project.dir);

    const list = await deployments(api, appId);
    const latest = list[0];
    const remote = latest ? (await api.get<{ files: Record<string, string> }>(`/v1/deployments/${latest.id}/source`)).files : {};
    const changes = diffSource(local, remote);
    if (latest && !Object.keys(changes).length && latest.status === "ready" && !values.force) {
      console.log(`No changes since deployment #${latest.number}. Use --force to deploy anyway.`);
      return;
    }

    // Build first: a broken build never becomes a deployment.
    const started = Date.now();
    const result = await build(esbuild, loadSnapshot(), local);
    if (!result.ok) throw new CliError(`Build failed:\n${result.errors.map((e) => `  ${e}`).join("\n")}`);
    for (const w of result.warnings) console.warn(`warning: ${w}`);
    const kb = result.filesJson.reduce((n, f) => n + f.size, 0) / 1024;
    console.log(`Built in ${Date.now() - started} ms (${result.filesJson.length} files, ${kb.toFixed(0)} KB)`);

    const dep = await api.post<Deployment>(`/v1/apps/${appId}/deployments`, {
      ...(latest && { baseDeploymentId: latest.id }),
      files: changes,
      ...(values.message && { message: values.message }),
    });
    for (const f of result.filesJson) {
      await api.request("PUT", `/v1/deployments/${dep.id}/bundle/files/${f.path}`, undefined, result.files[f.path] as Uint8Array<ArrayBuffer>);
    }
    await api.post(`/v1/deployments/${dep.id}/bundle/complete`, { files: result.filesJson });
    const changed = Object.keys(changes).length;
    console.log(`Deployed #${dep.number} as a preview (${changed} changed file${changed === 1 ? "" : "s"})`);

    if (values.promote) {
      await api.post(`/v1/apps/${appId}/promote`, { deploymentId: dep.id });
      console.log(`#${dep.number} is live`);
    } else {
      console.log(`Make it live with: euclid promote ${dep.number}`);
    }
  },

  async promote(args) {
    const { project, api } = projectApi();
    const dep = pick(await deployments(api, project.config.appId), args[0], (d) => d.status === "ready");
    await api.post(`/v1/apps/${project.config.appId}/promote`, { deploymentId: dep.id });
    console.log(`#${dep.number} is live`);
  },

  async deployments() {
    const { project, api } = projectApi();
    const list = await deployments(api, project.config.appId);
    if (!list.length) return console.log("No deployments yet. Run `euclid deploy`.");
    for (const d of list) {
      const when = new Date(d.createdAt).toLocaleString();
      console.log(`#${String(d.number).padEnd(4)} ${d.status.padEnd(11)} ${d.live ? "LIVE" : "    "}  ${d.createdVia.padEnd(4)} ${when}  ${d.message ?? ""}`);
    }
  },

  async pull(args) {
    const { project, api } = projectApi();
    const dep = pick(await deployments(api, project.config.appId), args[0]);
    const { files } = await api.get<{ files: Record<string, string> }>(`/v1/deployments/${dep.id}/source`);
    writeSource(project.dir, files);
    console.log(`Wrote ${Object.keys(files).length} files from deployment #${dep.number}`);
  },
};

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") return void console.log(HELP);
  const run = commands[cmd];
  if (!run) throw new CliError(`Unknown command "${cmd}".\n\n${HELP}`);
  await run(args);
}

main().catch((e) => {
  console.error(e instanceof CliError ? e.message : e);
  process.exit(1);
});
