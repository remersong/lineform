import { z } from "zod";
import { CardSpec } from "./card";

// euclid.json, as documented in docs/sdk.md.
export const ACCESS_MODES = ["private", "shared", "collect", "readonly"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

export const COLLECTION_NAME = /^[a-z][a-z0-9_]{0,39}$/;
export const SERVICE_NAME = /^[a-z][a-z0-9-]{0,39}$/;
export const DEVICE_FEATURES = ["location"] as const;

// Integrations (ADR-025). Hostnames only: no IPs, no localhost, no ports; "*." allows subdomains (map tiles).
const HOSTNAME = /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const isPublicHostname = (host: string) =>
  HOSTNAME.test(host) && !/(^|\.)(localhost|local|internal|home|lan|test|invalid|example)$/.test(host);

const Host = z.string().refine(isPublicHostname, "connects: use public hostnames like api.example.com (no https://, paths or IPs)");

const ServiceUrl = z.string().refine((raw) => {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.port && !url.username && !url.search && !url.hash && isPublicHostname(url.hostname) && !url.hostname.startsWith("*");
  } catch {
    return false;
  }
}, "services: url must be https://<public host>[/base/path], without a port, query or credentials");

/** How Euclid's server adds the owner's key to calls: as a header (with an optional prefix like "Bearer ") or a query parameter. */
const ServiceKey = z.union([
  z.object({ header: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/), prefix: z.string().max(20).optional() }).strict(),
  z.object({ query: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/) }).strict(),
]);

// Sharing (ADR-033, docs/people.md): what joining an app does. Presets cover most apps; the object fine-tunes.
/**
 * ADR-033. together: one small group, everyone connected. community: everyone with the app sees everything; joining
 * connects you with whoever shared it ("pairs" is its old name). circles: closed; you see your own data and that of
 * people you're connected with in the app. spaces: separate groups. solo: personal.
 */
export const SHARING_PRESETS = ["together", "community", "circles", "pairs", "spaces", "solo"] as const;
const SharingObject = z
  .object({
    groups: z.enum(["one", "spaces"]).optional(),
    connect: z.enum(["everyone", "sharer", "none"]).optional(),
    /** Who sees "shared" collections: everyone in the group, or each person's connections in the app (circles). */
    see: z.enum(["everyone", "connections"]).optional(),
    /** Who can bring people in: any member (as members), or only owners and admins. */
    invite: z.enum(["everyone", "admins"]).optional(),
    choose: z.array(z.enum(["sharer", "joiner"])).max(2).optional(),
  })
  .strict();
export const Sharing = z.union([z.enum(SHARING_PRESETS), SharingObject]);
export type Sharing = z.infer<typeof Sharing>;
export type SharingRules = {
  groups: "one" | "spaces" | "none";
  connect: "everyone" | "sharer" | "none";
  see: "everyone" | "connections";
  invite: "everyone" | "admins";
  choose: ("sharer" | "joiner")[];
};

/** A manifest's sharing as plain rules. No manifest (or no "sharing") means "together". */
export function sharingOf(m: Partial<Manifest> | null | undefined): SharingRules {
  const s = m?.sharing ?? "together";
  const base = { see: "everyone", invite: "everyone", choose: [] } as const;
  if (s === "together") return { ...base, groups: "one", connect: "everyone", choose: [] };
  if (s === "community" || s === "pairs") return { ...base, groups: "one", connect: "sharer", choose: [] };
  if (s === "circles") return { ...base, groups: "one", connect: "sharer", see: "connections", choose: [] };
  if (s === "spaces") return { ...base, groups: "spaces", connect: "everyone", choose: [] };
  if (s === "solo") return { ...base, groups: "none", connect: "none", invite: "admins", choose: [] };
  return { groups: s.groups ?? "one", connect: s.connect ?? "everyone", see: s.see ?? "everyone", invite: s.invite ?? "everyone", choose: s.choose ?? [] };
}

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
    /** Hosts the app calls directly from the device (added to its security policy). */
    connects: z.array(Host).max(20).optional(),
    /** APIs called through Euclid's server, which adds the owner's secret key so it never reaches devices. */
    services: z
      .record(z.string().regex(SERVICE_NAME, "Service names are lowercase letters, digits and -"), z.object({ url: ServiceUrl, key: ServiceKey.optional() }).strict())
      .optional(),
    /** Collections other apps may read, once this app's owner allows them (or they have the same owner). */
    exports: z.record(z.string(), z.literal("read")).optional(),
    /** Apps (by id) whose exported collections this app reads. */
    reads: z.array(z.uuid()).max(20).optional(),
    /** Device features the app uses. */
    device: z.array(z.enum(DEVICE_FEATURES)).max(DEVICE_FEATURES.length).optional(),
    /** The library card (ADR-029): the data src/card.tsx reads. */
    card: CardSpec.optional(),
    /** What sharing the app does (ADR-033): "together" (default), "pairs", "solo", or fine-tuned. */
    sharing: Sharing.optional(),
  })
  .strict()
  .superRefine((m, ctx) => {
    const rules = sharingOf(m);
    // Being built in order (docs/people.md); say so rather than accept something that doesn't work yet.
    if (rules.see === "connections" && rules.groups === "spaces")
      ctx.addIssue({ code: "custom", path: ["sharing", "see"], message: '"see": "connections" works with one group; spaces already keep groups apart' });
    // Circles' shared data is per person, so another app can't read it as a whole.
    if (rules.see === "connections" && Object.keys(m.exports ?? {}).some((c) => m.collections[c]?.access === "shared"))
      ctx.addIssue({ code: "custom", path: ["exports"], message: "In a circles app, shared collections are seen only by each person's connections, so they can't be exported" });
    // Other apps read exports without a space, so a "spaces" app has nothing it could export.
    if (rules.groups === "spaces" && Object.keys(m.exports ?? {}).length)
      ctx.addIssue({ code: "custom", path: ["exports"], message: "Apps with spaces can't export collections: each space's data is private to it" });
    if (rules.choose.length && rules.connect === "none")
      ctx.addIssue({ code: "custom", path: ["sharing", "choose"], message: 'sharing.choose needs connections: leave it out with "connect": "none"' });
    for (const [name, q] of Object.entries(m.card?.data ?? {})) {
      if ("collection" in q && !m.collections[q.collection]) ctx.addIssue({ code: "custom", path: ["card", "data", name], message: `card.data.${name}: "${"collection" in q ? q.collection : ""}" isn't one of your collections` });
    }
    for (const name of Object.keys(m.exports ?? {})) {
      const access = m.collections[name]?.access;
      if (!access) ctx.addIssue({ code: "custom", path: ["exports", name], message: `exports: "${name}" isn't one of your collections` });
      else if (access !== "shared" && access !== "readonly")
        ctx.addIssue({
          code: "custom",
          path: ["exports", name],
          message: `exports: "${name}" is ${access}; only shared or readonly collections can be exported (everyone using your app can already read those)`,
        });
    }
  });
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

/** What an app connects to, for showing people before and while they use it. */
export type Capabilities = { connects: string[]; services: string[]; reads: string[]; device: string[] };
export const capabilitiesOf = (m: Partial<Manifest> | null | undefined): Capabilities => ({
  connects: m?.connects ?? [],
  services: Object.entries(m?.services ?? {}).map(([, s]) => new URL(s.url).hostname),
  reads: m?.reads ?? [],
  device: m?.device ?? [],
});

/**
 * The security policy for an app's pages (docs/security.md). `self` is how the page refers to its own files: "'self'"
 * when they're served, or "inline" for single-file previews.
 */
export function appCsp(apiOrigin: string, connects: readonly string[] = [], self: "'self'" | "inline" = "'self'") {
  const hosts = connects.map((h) => `https://${h}`).join(" ");
  const own = self === "inline" ? "" : "'self' ";
  // Live data (ADR-032) is a WebSocket to the API, which CSP treats as its own scheme.
  const live = apiOrigin.replace(/^http/, "ws");
  return [
    "default-src 'none'",
    self === "inline" ? "script-src 'unsafe-inline'" : "script-src 'self'",
    `style-src ${own}'unsafe-inline'`,
    `img-src ${own}data: blob:${hosts && ` ${hosts}`}`,
    `font-src ${own}data:`,
    `connect-src ${apiOrigin} ${live}${hosts && ` ${hosts}`}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
