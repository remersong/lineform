import type { BuildOptions, BuildResult } from "@lineform/builder";
import { LOCK_FILE } from "@lineform/contracts";
import { api, ApiError } from "../api";

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, (r: never) => void>();

function ask<T>(message: { files: Record<string, string>; options?: BuildOptions; check?: boolean; typesFor?: string }): Promise<T> {
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; result: never }>) => {
    waiting.get(e.data.id)?.(e.data.result);
    waiting.delete(e.data.id);
  };
  const id = ++nextId;
  return new Promise((resolve) => {
    waiting.set(id, resolve as (r: never) => void);
    worker!.postMessage({ id, ...message });
  });
}

/**
 * Builds source in the background worker without uploading. Builds that get uploaded use the shared runtime
 * (ADR-028); the live preview packs everything into one page, so it doesn't.
 */
export const buildInWorker = (files: Record<string, string>, options: BuildOptions = {}) => ask<BuildResult>({ files, options });

/**
 * Mistakes that build but break when the app runs, like a name that doesn't exist (packages/builder/src/typecheck.ts). `lock`: from the
 * build, so code that uses npm packages is checked against their types.
 */
export const findProblems = (files: Record<string, string>, lock: string | null) => ask<string[]>({ files: { ...files, ...(lock && { [LOCK_FILE]: lock }) }, check: true });

/** Type definitions for an app's npm packages, for the editor. `lock`: its lineform.lock.json. */
export const findPackageTypes = (lock: string) => ask<Record<string, string>>({ files: {}, typesFor: lock });

/**
 * Builds a source-only deployment in the browser and uploads the bundle, or records the build log on failure. Another tab may
 * be building the same one (the walkthrough and the app's page both do): whichever finishes second has nothing left to do.
 */
export async function buildDeployment(deploymentId: string, onStep: (step: string) => void): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  try {
    return await buildAndUpload(deploymentId, onStep);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return { ok: true };
    throw e;
  }
}

async function buildAndUpload(deploymentId: string, onStep: (step: string) => void) {
  onStep("Fetching source");
  const { files } = await api.source(deploymentId);
  onStep("Building");
  const result = await buildInWorker(files, { runtime: true });
  if (!result.ok) {
    await api.fail(deploymentId, result.errors.join("\n"));
    return { ok: false as const, errors: result.errors };
  }
  await uploadBuild(deploymentId, result, onStep, [...(await findProblems(files, result.lock)), ...result.warnings], result.lock);
  return { ok: true as const };
}

/** Uploads a finished build for a source-only deployment and marks it ready. `lock`: for source that was saved without it. */
export async function uploadBuild(deploymentId: string, result: Extract<BuildResult, { ok: true }>, onStep: (step: string) => void = () => {}, warnings: string[] = [], lock: string | null = null) {
  for (const [i, f] of result.filesJson.entries()) {
    onStep(`Uploading ${i + 1}/${result.filesJson.length}`);
    await api.uploadFile(deploymentId, f.path, result.files[f.path]!);
  }
  onStep("Finishing");
  await api.complete(deploymentId, result.filesJson, warnings, lock);
}
