import type { BuildOptions, BuildResult } from "@euclid/builder";
import { api } from "../api";

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, (r: BuildResult) => void>();

/**
 * Builds source in the background worker without uploading. Builds that get uploaded use the shared runtime
 * (ADR-028); the live preview packs everything into one page, so it doesn't.
 */
export function buildInWorker(files: Record<string, string>, options: BuildOptions = {}): Promise<BuildResult> {
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; result: BuildResult }>) => {
    waiting.get(e.data.id)?.(e.data.result);
    waiting.delete(e.data.id);
  };
  const id = ++nextId;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, files, options });
  });
}

/** Builds a source-only deployment in the browser and uploads the bundle, or records the build log on failure. */
export async function buildDeployment(deploymentId: string, onStep: (step: string) => void) {
  onStep("Fetching source");
  const { files } = await api.source(deploymentId);
  onStep("Building");
  const result = await buildInWorker(files, { runtime: true });
  if (!result.ok) {
    await api.fail(deploymentId, result.errors.join("\n"));
    return { ok: false as const, errors: result.errors };
  }
  await uploadBuild(deploymentId, result, onStep);
  return { ok: true as const };
}

/** Uploads a finished build for a source-only deployment and marks it ready. */
export async function uploadBuild(deploymentId: string, result: Extract<BuildResult, { ok: true }>, onStep: (step: string) => void = () => {}) {
  for (const [i, f] of result.filesJson.entries()) {
    onStep(`Uploading ${i + 1}/${result.filesJson.length}`);
    await api.uploadFile(deploymentId, f.path, result.files[f.path]!);
  }
  onStep("Finishing");
  await api.complete(deploymentId, result.filesJson);
}
