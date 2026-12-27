// The lineform CLI: argument parsing and printing. The operations themselves live in @lineform/local (shared with the
// desktop app).
import { spawn } from "node:child_process";
import { hostname } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  Api,
  apiFor,
  browserSignIn,
  ConflictError,
  createProject,
  describePackages,
  findProject,
  LocalChangesError,
  LocalError,
  loadConfig,
  promote,
  pull,
  push,
  Remote,
  saveConfig,
  saveProject,
  signInMethods,
  status,
  VIA,
  type App,
} from "@lineform/local";

const DEFAULT_API = "http://localhost:8787";

const HELP = `lineform: build and deploy Lineform apps

  lineform login [--api <url>]                              sign in with Google in your browser
  lineform login --email <you@example.com> [--api <url>]   dev sign-in (local API with DEV_AUTH=1)
  lineform whoami
  lineform create <name> [--dir <path>]                     new app from the template
  lineform link <app id or slug>                            link this folder to an existing app
  lineform status                                           local changes, and whether the app has newer versions
  lineform deploy [-m <message>] [--promote] [--force]      build locally, upload a draft (--force: upload even if the app has newer versions)
  lineform promote [<number>]                               make a version live (default: newest ready)
  lineform deployments                                      list versions
  lineform pull [<number>] [--force]                        replace this folder's files with a version (--force: even if you changed files)
`;

const signedInApi = () => apiFor(loadConfig().apiUrl ?? DEFAULT_API);

function projectRemote() {
  const project = findProject();
  return { project, remote: new Remote(apiFor(project.config.apiUrl), project.config.appId) };
}

const commands: Record<string, (args: string[]) => Promise<void>> = {
  async login(args) {
    const { values } = parseArgs({ args, options: { email: { type: "string" }, api: { type: "string" } } });
    const apiUrl = (values.api ?? loadConfig().apiUrl ?? DEFAULT_API).replace(/\/$/, "");
    if (!values.email) {
      const methods = await signInMethods(apiUrl);
      if (!methods.google) throw new LocalError("This server has no Google sign-in. Use: lineform login --email <you@example.com> (local dev)");
      console.log("Opening your browser to sign in with Google…");
      const { token, me } = await browserSignIn(apiUrl, (url) => {
        spawn(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [url], { stdio: "ignore", detached: true }).unref();
        console.log(`If it didn't open: ${url}`);
      }, `CLI on ${hostname()}`);
      saveConfig({ apiUrl, token, email: me.email });
      return console.log(`Signed in as ${me.email} on ${apiUrl}`);
    }
    const session = await new Api(apiUrl).post<{ token: string }>("/v1/auth/dev-login", { email: values.email, surface: "cli" }).catch((e) => {
      throw new LocalError(`${(e as Error).message}\n(Dev login only works on a local API with DEV_AUTH=1.)`);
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
    if (!name) throw new LocalError("Usage: lineform create <name> [--dir <path>]");
    const project = await createProject(signedInApi(), name, values.dir);
    console.log(`Created "${name}" (${project.app.slug}) in ${path.relative(process.cwd(), project.dir) || "."}`);
    console.log("Next: run `pnpm install` in the repo, then `lineform deploy --promote` from the app folder.");
  },

  async link(args) {
    const target = args[0];
    if (!target) throw new LocalError("Usage: lineform link <app id or slug>");
    const api = signedInApi();
    const { owned, shared } = await api.get<{ owned: App[]; shared: App[] }>("/v1/apps");
    const app = [...owned, ...shared].find((a) => a.id === target || a.slug === target);
    if (!app) throw new LocalError(`No app "${target}" on this account`);
    saveProject(process.cwd(), { appId: app.id, apiUrl: api.baseUrl });
    console.log(`Linked this folder to "${app.name}" (${app.slug})`);
  },

  async status() {
    const { project, remote } = projectRemote();
    const s = await status(project, remote);
    console.log(`Started from: ${s.base ? `version ${s.base.number}` : "nothing yet (first deploy starts from the newest version)"}`);
    console.log(`Newest: ${s.latest ? `version ${s.latest.number} (${VIA[s.latest.createdVia] ?? s.latest.createdVia})` : "none"} · Live: ${s.live ? `version ${s.live.number}` : "none"}`);
    if (s.behind) console.log("The app has newer versions than your folder. Run `lineform pull` to merge them.");
    if (!s.changes.length) return console.log("No local changes.");
    console.log("Local changes:");
    for (const c of s.changes) console.log(`  ${c.kind.padEnd(8)} ${c.path}`);
  },

  async deploy(args) {
    const { values } = parseArgs({
      args,
      options: { message: { type: "string", short: "m" }, promote: { type: "boolean" }, force: { type: "boolean" } },
    });
    const { project, remote } = projectRemote();
    try {
      const r = await push(project, remote, { message: values.message, force: values.force, promote: values.promote });
      if (!r.pushed) return console.log(`No changes since version ${r.base.number}. Use --force to deploy anyway.`);
      console.log(`Built in ${r.buildMs} ms (${(r.bytes / 1024).toFixed(0)} KB)`);
      if (r.packages.length) console.log(`npm packages: ${describePackages(r.packages)}`);
      if (r.warnings.length) console.log(`${r.warnings.length} warning${r.warnings.length === 1 ? "" : "s"}:\n${r.warnings.map((w) => `  ${w}`).join("\n")}`);
      console.log(
        r.rebuiltOnly
          ? `Deployed version ${r.deployment.number} as a draft (same files, rebuilt with the latest Lineform SDK and kit)`
          : `Deployed version ${r.deployment.number} as a draft (${r.changed} changed file${r.changed === 1 ? "" : "s"})`,
      );
      console.log(r.promoted ? `Version ${r.deployment.number} is live` : `Try it in Lineform, or make it live with: lineform promote ${r.deployment.number}`);
    } catch (e) {
      if (e instanceof ConflictError) {
        throw new LocalError(
          `${e.message}\n` +
            "  • `lineform deploy --force` uploads your files anyway (they become the newest version)\n" +
            `  • \`lineform pull --force\` replaces your files with version ${e.latest.number} (your changes are lost)`,
        );
      }
      throw e;
    }
  },

  async promote(args) {
    const { remote } = projectRemote();
    const dep = await promote(remote, args[0] ? Number(args[0]) : undefined);
    console.log(`Version ${dep.number} is live`);
  },

  async deployments() {
    const { remote } = projectRemote();
    const list = await remote.deployments();
    if (!list.length) return console.log("No versions yet. Run `lineform deploy`.");
    for (const d of list) {
      const when = new Date(d.createdAt).toLocaleString();
      console.log(`#${String(d.number).padEnd(4)} ${d.status.padEnd(11)} ${d.live ? "LIVE" : "    "}  ${d.createdVia.padEnd(4)} ${when}  ${d.message ?? ""}`);
    }
  },

  async pull(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { force: { type: "boolean" } } });
    const { project, remote } = projectRemote();
    try {
      const r = await pull(project, remote, { number: positionals[0] ? Number(positionals[0]) : undefined, discardLocal: values.force });
      console.log(`Your folder now has version ${r.target.number} (${r.written} files${r.removed ? `, ${r.removed} removed` : ""}).`);
    } catch (e) {
      if (e instanceof LocalChangesError) {
        throw new LocalError(`${e.message}\n  • \`lineform deploy\` uploads them first\n  • \`lineform pull --force\` discards them`);
      }
      throw e;
    }
  },
};

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") return void console.log(HELP);
  const run = commands[cmd];
  if (!run) throw new LocalError(`Unknown command "${cmd}".\n\n${HELP}`);
  await run(args);
}

main().catch((e) => {
  console.error(e instanceof LocalError ? e.message : e);
  process.exit(1);
});
