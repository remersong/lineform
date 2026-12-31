import { z } from "zod";
import { CONTENT_KINDS } from "./ages";
import { CardSpec } from "./card";
import { Schedule, SCHEDULE_NAME, SECRET_NAME } from "./schedule";

// lineform.json, as documented in docs/sdk.md.
export const ACCESS_MODES = ["private", "shared", "sent", "collect", "readonly"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];
/** How many "on" steps a collection may be from its first item (reactions on messages on chats is 2). */
export const MAX_ON_DEPTH = 4;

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

/** How Lineform's server adds the owner's key to calls: as a header (with an optional prefix like "Bearer ") or a query parameter. */
const ServiceKey = z.union([
  z.object({ header: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/), prefix: z.string().max(20).optional() }).strict(),
  z.object({ query: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/) }).strict(),
]);

// Sharing (ADR-034, docs/people.md): who people are to each other in an app, which decides who "shared" means.
/**
 * everyone: everyone who has the app (the default). groups: the people in your group; each group has its own people and
 * data. connections: people you're connected with in this app (not Lineform friends, ADR-038).
 */
export const SHARING_KINDS = ["everyone", "groups", "connections"] as const;
/** Names from ADR-033 and 034. Versions that use them keep working, and new ones still build (with a warning). */
export const OLD_SHARING: Record<string, string> = { together: "everyone", spaces: "groups", circles: "connections", friends: "connections", community: "everyone", pairs: "everyone", solo: "everyone" };
const SharingObject = z
  .object({
    groups: z.enum(["one", "spaces"]).optional(),
    connect: z.enum(["everyone", "sharer", "none"]).optional(),
    see: z.enum(["everyone", "connections"]).optional(),
    invite: z.enum(["everyone", "admins"]).optional(),
    choose: z.array(z.enum(["sharer", "joiner"])).max(2).optional(),
  })
  .strict();
export const Sharing = z.union([z.enum([...SHARING_KINDS, "together", "community", "circles", "friends", "pairs", "spaces", "solo"]), SharingObject]);
export type Sharing = z.infer<typeof Sharing>;

/** npm packages an app picks a version of (ADR-042): "zustand": "5.0.8", or a range. */
const PACKAGE_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-zA-Z0-9~-][\w.~-]*$/;
const COMES_WITH_LINEFORM = /^(react|react-dom|@lineform\/.*)$/;
const PackageVersion = z.string().max(100).regex(/^[\w.^~<>=|*+ -]+$/, 'packages: give a version from npm, like "5.0.8" or "^5.0.0"');

export const FIND_PEOPLE = ["none", "suggestions", "everyone"] as const;
export type SharingRules = {
  groups: "one" | "spaces" | "none";
  /** Who joining makes you known to on Lineform (People pages, quick sharing). Never gives access to data by itself. */
  connect: "everyone" | "sharer" | "none";
  /** Whether that also connects you in the app, which is what "connections" apps go by. */
  inApp: boolean;
  /** Who sees "shared" collections: everyone (in the app or group), or each person's connections in the app. */
  see: "everyone" | "connections";
  invite: "everyone" | "admins";
  choose: ("sharer" | "joiner")[];
  /**
   * Who a person can find in the app (ADR-035). everyone: the whole list. suggestions: also people your connections are connected with. none:
   * their connections and requests, and whoever is behind things they can see.
   */
  find: "everyone" | "suggestions" | "none";
};

/** A manifest's sharing as plain rules. No manifest (or no "sharing") means "everyone". */
export function sharingOf(m: Partial<Manifest> | null | undefined): SharingRules {
  const s = m?.sharing ?? "everyone";
  // Off in "connections" apps unless the developer turns it on. Apps from before this setting keep listing everyone.
  const find = m?.findPeople ?? (s === "connections" || s === "friends" ? "none" : "everyone");
  const base = { find, see: "everyone", invite: "everyone", inApp: false, choose: [] as SharingRules["choose"] } as const;
  if (s === "everyone" || s === "together") return { ...base, groups: "one", connect: "sharer" };
  if (s === "groups" || s === "spaces") return { ...base, groups: "spaces", connect: "everyone" };
  if (s === "connections" || s === "friends" || s === "circles") return { ...base, groups: "one", connect: "sharer", inApp: true, see: "connections" };
  if (s === "community" || s === "pairs") return { ...base, groups: "one", connect: "sharer", inApp: true };
  if (s === "solo") return { ...base, groups: "none", connect: "none", invite: "admins" };
  return { groups: s.groups ?? "one", connect: s.connect ?? "everyone", inApp: true, see: s.see ?? "everyone", invite: s.invite ?? "everyone", choose: s.choose ?? [], find };
}

const CollectionName = z.string().regex(COLLECTION_NAME, "Collection names must be lowercase letters, digits and _, starting with a letter");
/** Who sees a collection's items (`access`, or `on`: whoever sees the item it belongs to), and who can change them. */
/** What guests may do in a collection (ADR-047). Without this, nothing. */
const Guests = z
  .object({
    /** See every item. Without it, only the ones they added. */
    see: z.boolean().optional(),
    /** Add items, and change and delete the ones they added. */
    add: z.boolean().optional(),
    /** Change these fields of any item they see; true: every field. */
    change: z.union([z.literal(true), z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/, "guests.change lists field names")).min(1).max(20)]).optional(),
  })
  .strict();
export type Guests = z.infer<typeof Guests>;

const Collection = z
  .object({
    access: z.enum(ACCESS_MODES).optional(),
    on: CollectionName.optional(),
    /** Leave out: whoever added it. "anyone": anyone who can see it. */
    edit: z.literal("anyone").optional(),
    /** "server": only the app's server adds, changes and deletes items (ADR-045). Not even the owner can from the app. */
    write: z.literal("server").optional(),
    /** The app's server may read everyone's items here, not only the caller's (ADR-053). People see this before they join. */
    serverReads: z.boolean().optional(),
    guests: Guests.optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.serverReads && c.on) ctx.addIssue({ code: "custom", path: ["serverReads"], message: `"serverReads" goes on the collection these belong to ("${c.on}")` });
    const g = c.guests;
    if (g) {
      const no = (message: string) => ctx.addIssue({ code: "custom", path: ["guests"], message: `guests: ${message}` });
      if (!g.see && !g.add && !g.change) no('say what they can do: "see", "add" or "change"');
      if (c.access === "sent") no('"sent" items go to people with accounts, so guests can\'t use them');
      if (g.see && (c.access === "private" || c.access === "collect")) no(`in a "${c.access}" collection guests only ever see what they added, so take out "see"`);
      if (g.change && !g.see) no('"change" is for items they can see, so add "see": true. They can always change what they added');
      if ((g.add || g.change) && c.access === "readonly") no('only admins write to a "readonly" collection. Use "shared"');
      if ((g.add || g.change) && c.write) no('only the server writes here, so guests can only "see"');
    }
    if (!!c.access === !!c.on) ctx.addIssue({ code: "custom", message: 'give each collection either "access" or "on"' });
    if (c.edit && c.write) ctx.addIssue({ code: "custom", path: ["write"], message: '"write": "server" means nobody edits from the app, so take out "edit"' });
    if (c.edit && c.access && c.access !== "shared" && c.access !== "sent") ctx.addIssue({ code: "custom", path: ["edit"], message: `"edit": "anyone" works with "shared", "sent" or "on", not "${c.access}"` });
  });
export type Collection = z.infer<typeof Collection>;

/** The collection at the end of an "on" chain, which decides who sees the items. Null if the chain is broken. */
export function rootCollection(collections: Record<string, Collection>, name: string): string | null {
  for (let steps = 0; steps <= MAX_ON_DEPTH; steps++) {
    const c = Object.hasOwn(collections, name) ? collections[name] : undefined; // names like "constructor" are allowed
    if (!c) return null;
    if (!c.on) return name;
    name = c.on;
  }
  return null;
}

/** A collection and every collection on it, directly or not. */
export function withDependents(collections: Record<string, Collection>, name: string): string[] {
  const out = [name];
  for (let i = 0; i < out.length; i++) for (const [n, c] of Object.entries(collections)) if (c.on === out[i] && !out.includes(n)) out.push(n);
  return out;
}

/** Settings that still work but have a newer name, for build output. */
export function manifestWarnings(m: Manifest): string[] {
  // Without an answer the app has no age rating, and people under 18 can't open it unless it's their own (ADR-052).
  const unrated = m.contains ? [] : [`lineform.json: say what's in the app, for its age rating. "contains": [] if it has none of these: ${CONTENT_KINDS.join(", ")}`];
  if (typeof m.sharing !== "string" || !OLD_SHARING[m.sharing]) return unrated;
  return [`lineform.json: "sharing": "${m.sharing}" is an old name. Use "${OLD_SHARING[m.sharing]}"${m.sharing === "solo" ? ' with "private" collections' : ""}`, ...unrated];
}

export const Manifest = z
  .object({
    name: z.string().min(1).max(40),
    icon: z.string().min(1).max(40).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "color must be #rrggbb")
      .optional(),
    collections: z.record(CollectionName, Collection),
    /** What's in it that isn't for everyone (ADR-052), which decides its age rating. []: nothing. Left out: its maker hasn't said. */
    contains: z.array(z.enum(CONTENT_KINDS)).max(CONTENT_KINDS.length).optional(),
    /** Hosts the app calls directly from the device (added to its security policy). */
    connects: z.array(Host).max(20).optional(),
    /** APIs called through Lineform's server, which adds the owner's secret key so it never reaches devices. */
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
    /** Versions of npm packages (ADR-042). Optional: any package the code imports works, at the newest version when it was added. */
    packages: z.record(z.string(), PackageVersion).optional(),
    /** Who "shared" means (ADR-034): "everyone" (default), "groups" or "connections". */
    sharing: Sharing.optional(),
    /** Who people can find in the app (ADR-035). Connections apps: "none" unless set. Everyone apps: "everyone" unless set. */
    findPeople: z.enum(FIND_PEOPLE).optional(),
    /** When the server's jobs run (ADR-044): "0 9 * * 1" is Mondays at 9:00 UTC; { cron, timezone } for another zone. */
    schedules: z
      .record(z.string().regex(SCHEDULE_NAME, "Schedule names are lowercase letters, digits and -"), Schedule)
      .refine((s) => Object.keys(s).length <= 10, "An app can have 10 schedules")
      .optional(),
    /**
     * For apps with a way in of their own (ADR-047): "enter": "server" sends guests through guests.enter in server/index.ts. {} is enough for an
     * app whose guests only use its server.
     */
    guests: z.object({ enter: z.literal("server").optional() }).strict().optional(),
    /** Names of values the server reads with ctx.secret(). The owner sets them on the app's page; they're never in the code. */
    secrets: z.array(z.string().regex(SECRET_NAME, "Secret names are lowercase letters, digits and _")).max(20).optional(),
  })
  .strict()
  .superRefine((m, ctx) => {
    for (const name of Object.keys(m.packages ?? {})) {
      const message = COMES_WITH_LINEFORM.test(name)
        ? `packages: ${name} comes with Lineform, which picks its version. Take it out`
        : PACKAGE_NAME.test(name) ? null : `packages: "${name}" isn't a package name. Use one from npm, like zustand or @scope/name, without a path`;
      if (message) ctx.addIssue({ code: "custom", path: ["packages", name], message });
    }
    const rules = sharingOf(m);
    for (const [name, c] of Object.entries(m.collections)) {
      if (!c.guests) continue;
      const no = (message: string) => ctx.addIssue({ code: "custom", path: ["collections", name, "guests"], message: `guests: ${message}` });
      if (rules.see === "connections" && c.access === "shared") no("in a connections app, shared items are for people who are connected, and guests aren't. Use \"readonly\", \"collect\" or \"private\"");
      const parent = c.on && Object.hasOwn(m.collections, c.on) ? m.collections[c.on] : undefined;
      if (parent && !parent.guests) no(`these belong to items in "${c.on}", so guests need to be able to use that too`);
      const own = parent && (parent.access === "private" || parent.access === "collect");
      if (c.guests.see && parent?.guests && !parent.guests.see && !own) no(`these belong to items in "${c.on}", which guests can't see. Add "see": true there`);
    }
    for (const [name, c] of Object.entries(m.collections)) {
      if (!c.on) continue;
      if (!Object.hasOwn(m.collections, c.on)) ctx.addIssue({ code: "custom", path: ["collections", name, "on"], message: `"${c.on}" isn't one of your collections` });
      else if (!rootCollection(m.collections, name)) ctx.addIssue({ code: "custom", path: ["collections", name, "on"], message: `"on" must lead to a collection with "access" within ${MAX_ON_DEPTH} steps` });
    }
    if (m.findPeople && rules.groups === "spaces") ctx.addIssue({ code: "custom", path: ["findPeople"], message: "Groups already keep people apart: everyone in a group sees each other" });
    if (m.findPeople === "suggestions" && rules.see !== "connections")
      ctx.addIssue({ code: "custom", path: ["findPeople"], message: '"suggestions" are people your connections are connected with, so they need "sharing": "connections"' });
    if (rules.see === "connections" && rules.groups === "spaces")
      ctx.addIssue({ code: "custom", path: ["sharing", "see"], message: '"see": "connections" works with one group; groups are already kept apart' });
    // In a connections app, shared data is per person, so another app can't read it as a whole.
    if (rules.see === "connections" && Object.keys(m.exports ?? {}).some((c) => m.collections[c]?.access === "shared"))
      ctx.addIssue({ code: "custom", path: ["exports"], message: "In a connections app, shared collections are seen only by each person's connections, so they can't be exported" });
    // Other apps read exports without a space, so a "groups" app has nothing it could export.
    if (rules.groups === "spaces" && Object.keys(m.exports ?? {}).length)
      ctx.addIssue({ code: "custom", path: ["exports"], message: "Apps with groups can't export collections: each group's data is private to it" });
    if (rules.choose.length && rules.connect === "none")
      ctx.addIssue({ code: "custom", path: ["sharing", "choose"], message: 'sharing.choose needs connections: leave it out with "connect": "none"' });
    for (const [name, q] of Object.entries(m.card?.data ?? {})) {
      if ("collection" in q && !m.collections[q.collection]) ctx.addIssue({ code: "custom", path: ["card", "data", name], message: `card.data.${name}: "${"collection" in q ? q.collection : ""}" isn't one of your collections` });
    }
    for (const name of Object.keys(m.exports ?? {})) {
      const access = m.collections[name] && (m.collections[name].access ?? `on "${m.collections[name].on}"`);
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

/** Whether an app has anything for guests, so links for them make sense. */
export const hasGuests = (m: Partial<Manifest> | null | undefined) => !!m?.guests || Object.values(m?.collections ?? {}).some((c) => c.guests);

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; error: string };

export function parseManifest(text: string | undefined): ManifestResult {
  if (text === undefined) return { ok: false, error: "Missing lineform.json" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "lineform.json is not valid JSON" };
  }
  const result = Manifest.safeParse(json);
  return result.success
    ? { ok: true, manifest: result.data }
    : { ok: false, error: `lineform.json: ${z.prettifyError(result.error)}` };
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
 * when they're served, or "inline" for single-file previews. In a sandboxed frame on the web it has to be the site's address: Safari (26.5)
 * takes 'self' there to mean the frame's own, opaque origin, and blocks every file.
 *
 * WebAssembly and background workers are allowed (ADR-051), eval isn't. A worker starts from a blob or data: address, which carries this same policy, so it reaches
 * no more than the page does. A one-page preview is all inline, so its workers' code comes from blobs too.
 */
export function appCsp(apiOrigin: string, connects: readonly string[] = [], self: "'self'" | "inline" | `http${string}` = "'self'") {
  const hosts = connects.map((h) => `https://${h}`).join(" ");
  const own = self === "inline" ? "" : `${self} `;
  // Live data (ADR-032) is a WebSocket to the API, which CSP treats as its own scheme.
  const live = apiOrigin.replace(/^http/, "ws");
  return [
    "default-src 'none'",
    self === "inline" ? "script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:" : `script-src ${self} 'wasm-unsafe-eval'`,
    `worker-src ${own}blob: data:`, // its own files too: Safari checks what a worker imports against this
    `style-src ${own}'unsafe-inline'`,
    // People's pictures come from the API, and nothing else there does.
    `img-src ${own}data: blob: ${apiOrigin}/v1/pictures/${hosts && ` ${hosts}`}`,
    `font-src ${own}data:`,
    `media-src ${own}data: blob:${hosts && ` ${hosts}`}`,
    // Its own files too: libraries fetch theirs. data: and blob: are what the app already has.
    `connect-src ${apiOrigin} ${live}${hosts && ` ${hosts}`} ${own}data: blob:`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
