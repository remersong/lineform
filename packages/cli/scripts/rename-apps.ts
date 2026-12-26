// Moves every app you own from one platform name to another, after the platform itself was renamed (docs/renaming.md): takes
// each app's live version, changes the name in its files, builds it, and saves it as a new version. Old versions stay as they were.
//
//   pnpm --filter @lineform/cli exec tsx scripts/rename-apps.ts --from oldname --to newname           builds everything, saves nothing
//   … --save                                                                                            and saves and makes it live
//
// Uses the CLI's sign-in, or LINEFORM_API_URL and LINEFORM_TOKEN.
import { parseArgs } from "node:util";
import { diffSource } from "@lineform/contracts";
import { apiFor, buildSource, loadConfig, Remote, type App, type Deployment } from "@lineform/local";

const { values } = parseArgs({ options: { from: { type: "string" }, to: { type: "string" }, save: { type: "boolean" } } });
const { from, to } = values;
if (!from || !to || !/^[a-z]+$/.test(from + to)) throw new Error("Usage: --from oldname --to newname [--save]");

const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const rename = (s: string) => s.replaceAll(from, to).replaceAll(upper(from), upper(to)).replaceAll(from.toUpperCase(), to.toUpperCase());
const renameFiles = (files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([p, text]) => [rename(p), rename(text)]));

const api = apiFor(loadConfig().apiUrl!);
const { owned, shared } = await api.get<{ owned: App[]; shared: App[] }>("/v1/apps");
let failed = 0;

async function save(remote: Remote, files: Record<string, string>, message: string) {
  const result = await buildSource(files, { runtime: true });
  if (!result.ok) throw new Error(result.errors.join("\n    "));
  if (!values.save) return null;
  const newest = (await remote.deployments())[0]!;
  const dep = await api.post<Deployment>(`/v1/apps/${remote.appId}/deployments`, { baseDeploymentId: newest.id, files: diffSource(files, await remote.source(newest.id)), message });
  for (const f of result.filesJson) await api.request("PUT", `/v1/deployments/${dep.id}/bundle/files/${f.path}`, undefined, result.files[f.path] as Uint8Array<ArrayBuffer>);
  await api.post(`/v1/deployments/${dep.id}/bundle/complete`, { files: result.filesJson });
  return dep;
}

for (const app of shared) console.log(`-  ${app.slug}: not yours, its owner has to do it`);
for (const app of owned) {
  const remote = new Remote(api, app.id);
  const versions = await remote.deployments();
  const live = versions.find((d) => d.live);
  const newest = versions[0];
  if (!newest) {
    console.log(`-  ${app.slug}: no versions`);
    continue;
  }
  try {
    const source = await remote.source((live ?? newest).id);
    const draft = live && newest.id !== live.id ? await remote.source(newest.id) : null; // a newer draft goes back on top
    const files = renameFiles(source);
    if (!Object.keys(diffSource(files, source)).length) {
      console.log(`ok ${app.slug}: already done`);
      continue;
    }
    const dep = await save(remote, files, `Uses the ${upper(to)} name`);
    if (dep && live) await api.post(`/v1/apps/${app.id}/promote`, { deploymentId: dep.id });
    let note = "";
    if (draft) {
      try {
        await save(remote, renameFiles(draft), newest.message ?? "Draft");
        note = `, and its newer draft (${newest.number})`;
      } catch {
        note = `. Its newer draft (${newest.number}) doesn't build, so it was left`;
      }
    }
    console.log(`ok ${app.slug}: ${dep ? `version ${dep.number}${live ? " is live" : ""}` : "builds"}${note}`);
  } catch (e) {
    failed++;
    console.log(`!! ${app.slug}: ${(e as Error).message}`);
  }
}
if (failed) process.exitCode = 1;
