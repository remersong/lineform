import { z } from "zod";

// euclid.json, as documented in docs/sdk.md.
export const ACCESS_MODES = ["private", "shared", "collect", "readonly"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

export const COLLECTION_NAME = /^[a-z][a-z0-9_]{0,39}$/;

export const Manifest = z
  .object({
    name: z.string().min(1).max(40),
    icon: z.string().min(1).max(40).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "color must be #rrggbb")
      .optional(),
    collections: z.record(
      z.string().regex(COLLECTION_NAME, "Collection names must be lowercase letters, digits and _, starting with a letter"),
      z.object({ access: z.enum(ACCESS_MODES) }).strict(),
    ),
  })
  .strict();
export type Manifest = z.infer<typeof Manifest>;

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; error: string };

export function parseManifest(text: string | undefined): ManifestResult {
  if (text === undefined) return { ok: false, error: "Missing euclid.json" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "euclid.json is not valid JSON" };
  }
  const result = Manifest.safeParse(json);
  return result.success
    ? { ok: true, manifest: result.data }
    : { ok: false, error: `euclid.json: ${z.prettifyError(result.error)}` };
}
