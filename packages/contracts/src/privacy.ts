// Who can see what people add to an app, worked out from its lineform.json (ADR-053). The API uses it to decide when to ask people again, and
// the shells show it in the same words.
import { rootCollection, sharingOf, type Manifest } from "./manifest";

type M = Partial<Manifest> | null | undefined;

/** Who sees a collection's items, from fewest people to most. "connections": a shared collection in a connections app. */
const LEVELS = ["readonly", "private", "sent", "connections", "collect", "shared"] as const;
export type Seen = (typeof LEVELS)[number];

export function seenBy(m: M, collection: string): Seen | null {
  const collections = m?.collections ?? {};
  const root = rootCollection(collections, collection);
  if (!root) return null;
  const access = collections[root]!.access!;
  return access === "shared" && sharingOf(m).see === "connections" ? "connections" : access;
}

/** Whether the app's server may read this collection's items when they aren't the caller's. What everyone sees, it always may. */
export function serverReads(m: M, collection: string): boolean {
  const seen = seenBy(m, collection);
  const root = rootCollection(m?.collections ?? {}, collection);
  const rule = root ? m!.collections![root]! : null;
  return seen === "shared" || seen === "readonly" || seen === "collect" || rule?.serverReads === true || rule?.write === "server"; // what only it writes, it knows
}

const hostsOf = (m: M) => [...new Set([...(m?.connects ?? []), ...Object.values(m?.services ?? {}).map((s) => new URL(s.url).hostname)])];

/** `sealed`: nothing you add can reach anyone else, whatever the app's code does. The rest is for reading. */
export type Privacy = { sealed: boolean; lines: string[] };

/** What an app can do with what you add. `server`: it has code on Lineform's servers. */
export function privacyOf(m: M, server: boolean): Privacy {
  const names = Object.keys(m?.collections ?? {});
  const at = (level: Seen) => names.filter((n) => !m!.collections![n]!.on && seenBy(m, n) === level);
  const others = [...at("shared"), ...at("connections"), ...at("collect"), ...at("sent")];
  const hosts = hostsOf(m);
  const guests = names.some((n) => m!.collections![n]!.guests);
  if (!others.length && !hosts.length && !server && !guests)
    return { sealed: true, lines: [at("private").length ? "Only you can see what you add. The app isn't allowed to send it to anyone, including whoever made it." : "This app doesn't keep anything you add."] };

  const list = (a: string[]) => new Intl.ListFormat("en").format(a.map((n) => n.replaceAll("_", " ")));
  const lines: string[] = [];
  const everyone = sharingOf(m).groups === "spaces" ? "Everyone in your group" : "Everyone in the app";
  if (at("shared").length) lines.push(`${everyone} sees: ${list(at("shared"))}`);
  if (at("connections").length) lines.push(`People you connect with in the app see: ${list(at("connections"))}`);
  if (at("sent").length) lines.push(`You and the people you send it to see: ${list(at("sent"))}`);
  if (at("collect").length) lines.push(`You and the people who run the app see: ${list(at("collect"))}`);
  if (at("private").length) lines.push(`The app shows only you: ${list(at("private"))}`);
  const read = names.filter((n) => !m!.collections![n]!.on && m!.collections![n]!.serverReads);
  if (server && read.length) lines.push(`The app's server, written by its maker, reads everyone's: ${list(read)}`);
  else if (server) lines.push("The app has a server, written by its maker, which gets what the app sends it");
  if (hosts.length) lines.push(`The app can send data to ${new Intl.ListFormat("en").format(hosts)}`);
  if (guests) lines.push("People with a guest link can see or add some things");
  if (at("private").length || at("sent").length || at("connections").length) lines.push("Whoever made the app can't look up what isn't shared with them, but the app's own code could pass it on");
  return { sealed: false, lines };
}

/** For someone's own copy of an app: they own it and nobody else is in it, so all that's left is where it can send things. */
export function copyPrivacy(m: M): string[] {
  const hosts = hostsOf(m);
  return ["It's yours. Whoever made it isn't in it, can't see what you add, and isn't told you took it.", hosts.length ? `It can send data to ${new Intl.ListFormat("en").format(hosts)}` : "It isn't allowed to send what you add anywhere."];
}

/**
 * What a newer version could show to more people than the one someone agreed to, in words. Empty: nothing, so there's nothing to ask.
 * What they already added keeps its old rules either way.
 */
export function widened(before: { manifest: M; server: boolean }, now: { manifest: M; server: boolean }): string[] {
  const out: string[] = [];
  const was = before.manifest, is = now.manifest;
  const label = (n: string) => n.replaceAll("_", " ");
  const who: Record<Seen, string> = {
    readonly: "", private: "only you", sent: "the people it's sent to", connections: "people you connect with", collect: "the people who run the app",
    shared: sharingOf(is).groups === "spaces" ? "everyone in your group" : "everyone in the app",
  };
  const sealed = privacyOf(was, before.server).sealed;
  for (const n of Object.keys(is?.collections ?? {})) {
    const old = seenBy(was, n), seen = seenBy(is, n)!;
    const wider = old ? LEVELS.indexOf(seen) > LEVELS.indexOf(old) && old !== "readonly" : sealed && seen !== "private" && seen !== "readonly";
    if (wider) out.push(`What you add to ${label(n)} can be seen by ${who[seen]}`);
    if (is!.collections![n]!.guests && !was?.collections?.[n]?.guests && old && old !== "readonly") out.push(`People with a guest link can use ${label(n)}`);
    if (now.server && old && ["private", "sent", "connections"].includes(seen) && serverReads(is, n) && !(before.server && serverReads(was, n)) && !wider && !is!.collections![n]!.on) out.push(`The app's server can read everyone's ${label(n)}`);
    if (is?.exports?.[n] && !was?.exports?.[n] && old && old !== "readonly") out.push(`Other apps can read ${label(n)}`);
  }
  // One group for everyone, where there used to be separate ones.
  if (sharingOf(was).groups === "spaces" && sharingOf(is).groups !== "spaces") out.push("Everyone in the app shares the same things, not only your group");
  if (now.server && !before.server) out.push("The app has a server, written by its maker, which gets what the app sends it");
  const known = new Set(hostsOf(was));
  const added = hostsOf(is).filter((h) => !known.has(h));
  if (added.length) out.push(`The app can send data to ${new Intl.ListFormat("en").format(added)}`);
  return out;
}
