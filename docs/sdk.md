# App contract: manifest, SDK, bridge

Agents will learn the platform from this doc and from the template, so keep it accurate and keep the surface
small.

## App source layout (from `templates/react`)
```
lineform.json
index.html
src/main.tsx
src/App.tsx
src/data.ts        the app's data layer: collection types, hooks to read, functions to write
server/index.ts    optional backend, run by Lineform in its own sandbox (ADR-031, docs/backends.md)
src/**/*.ts(x), src/**/*.css
CLAUDE.md          agent instructions for building on Lineform (shipped with the template)
```

## Manifest: `lineform.json`
```jsonc
{
  "name": "Turns",
  "icon": "repeat",              // a lucide icon name (an emoji works but shows as a monogram)
  "color": "#0d9488",
  "contains": [],                // for the age rating (ADR-052): "medical", "mature" (16+), "alcohol", "sexual", "violence",
                                 // "gambling", "dating" (18+). Left out: no rating, and closed to people under 18
  "collections": {
    "chores": { "access": "shared" },   // { name, at }: what needs doing and when
    "done": { "access": "shared" },     // one per chore per day: "dishes-2026-12-25"
    "notes": { "access": "private" }    // each person's own reminders to self
  }
}
```
Integrations (ADR-025), all optional:
```jsonc
  "connects": ["nominatim.openstreetmap.org", "*.tile.openstreetmap.org"], // fetch() these directly
  "schedules": { "weekly-tally": { "cron": "0 9 * * 1", "timezone": "America/New_York" } }, // the server's jobs (ADR-044); a plain string is UTC
  "secrets": ["dishwasher_key"],                 // read by the server with ctx.secret(); the owner sets the values on the app page
  "services": {                                  // called through Lineform, which adds the owner's key
    "maps": { "url": "https://maps.googleapis.com/maps/api", "key": { "query": "key" } },
    "weather": { "url": "https://api.example.com", "key": { "header": "Authorization", "prefix": "Bearer " } }
  },
  "sharing": "everyone",                          // or "groups" or "connections" (ADR-034, 038, docs/people.md). Older names
                                                  // and the object form still build, with a warning
  "findPeople": "suggestions",                    // "none", "suggestions" (connections of connections) or "everyone": who people
                                                  // can find (ADR-035). Default: "none" in "connections" apps, else "everyone"
  "exports": { "events": "read" },               // shared/readonly collections other apps may read
  "reads": ["<app id>"],                         // apps whose exports this app reads
  "device": ["location"]
```
Guests (ADR-047), optional: what people without an account may do, from a link the owner makes. Closed unless a collection opens it.
```jsonc
  "guests": { "enter": "server" },                // the app asks who they are: guests.enter in server/index.ts
  "collections": {
    "items": { "access": "shared", "guests": { "see": true, "add": true, "change": ["low"] } }  // "change": true for every field
  }
```
npm packages (ADR-042), optional: versions of packages the app imports. Anything not listed uses the newest version from when it was first
built. React, the SDK and the kit can't be listed.
```jsonc
  "packages": { "three": "0.180.0", "zustand": "^5.0.0" }
```
A package's file can be imported for its address: `import wasm from "some-lib/engine.wasm?url"`. WebAssembly, workers, audio and video work, and
`eval` doesn't (ADR-051).

The build writes the exact versions and checksums to `lineform.lock.json`, which is saved with the source. Delete it to move everything to
newer versions.

SDK: `lineform.services.fetch(name, path, init?)` → `Response`; `lineform.apps.read(appId, collection, query?)` →
`{ items, nextCursor? }` (no `ownerId`); `lineform.location.get()` → `{ latitude, longitude, accuracy }` (bridge
message `device.location`; errors `not_declared`, `permission_denied`, `location_unavailable`).

Library card (ADR-029), optional: what `src/card.tsx` reads, at most 5 queries. String values may use `{date}` (the
person's local date) and `{me}` (their account id):
```jsonc
  "card": { "data": {
    "dishes": { "collection": "done", "id": "dishes-{date}" },              // one document or null
    "today": { "collection": "done", "where": { "date": "{date}" } }          // up to 20 documents
  } }
```

Validated with Zod by the builder. `name` is at most 40 chars. Collection names match `^[a-z][a-z0-9_]{0,39}$`.
Each collection has either `access` (`private | shared | sent | collect | readonly`) or `on` (the collection its items
belong to), and optionally `"edit": "anyone"` for `shared`, `sent` and `on` collections, or
`"write": "server"` for any (see `data-model.md`).
`"serverReads": true`, on a `private` or `sent` collection, lets the app's server read everyone's items there, not only the caller's. People are told
before they join, and asked if a later version adds it (ADR-053). Nobody who runs an app sees others' `private` items either way.

## SDK: `@lineform/sdk`
```ts
import { lineform } from "@lineform/sdk";

await lineform.ready();                         // resolves after the shell's `init`. Data, server and service calls wait by themselves

// Context
lineform.user;        // { id, displayName, picture }: name and picture are null if the person doesn't share them with this app (ADR-046)
lineform.app;         // { id, name, role: 'owner'|'admin'|'member', env: 'prod'|'preview', deploymentNumber }
lineform.surface;     // 'ios' | 'web'

// Data
const n = await lineform.data.insert("notes", { text: "Buy dish soap" });
await lineform.data.update("notes", n.id, { done: true });      // shallow merge
await lineform.data.remove("notes", n.id);
const one  = await lineform.data.get("chores", "dishes");
const page = await lineform.data.query("done", {
  where:   { choreId: "dishes", date: { gte: "2026-12-01" } }, // ops: eq (bare value), ne, gt, gte, lt, lte, in
  orderBy: "-createdAt",                                      // field or -field; createdAt/updatedAt or a data field
  limit:   50,                                                // max 100
  cursor:  undefined,
});
// page = { items: Doc[], nextCursor?: string }
// Cursors are offsets: exact for unchanging data, but pages can shift if documents are added between requests.
// Documents written by earlier deployments may have an older shape: handle missing or old fields in code.

// "on" collections: say which item it belongs to. "sent" collections: say who gets it.
await lineform.data.insert("replies", { text: "I'll do it" }, { on: chore.id });   // → { …, on }
await lineform.data.query("replies", { where: { on: chore.id } });
await lineform.data.insert("swaps", { text: "Trade days?" }, { to: [sam.id] });    // → { …, to }
await lineform.data.update("swaps", id, {}, { to: [sam.id, alex.id] });            // its author; others may only take themselves off

await lineform.data.set("done", "dishes-2026-12-25", { choreId: "dishes", date: "2026-12-25" });  // create-or-replace with your own id

// When people act at once (ADR-045)
await lineform.data.increment("chores", "dishes", { timesDone: 1 });                                  // every one counts
await lineform.data.update("chores", c.id, { takenBy: me }, { ifUnchanged: c.updatedAt });            // else LineformError "changed"
await lineform.data.set("done", "dishes-2026-12-25", { choreId: "dishes" }, { ifMissing: true });     // else LineformError "exists"

// Reminders (iOS only; on web, lineform.reminders.supported === false and calls are no-ops)
await lineform.reminders.set({
  id: "dishes",                               // unique within the app: a-z, 0-9 and -
  title: "Your turn: dishes",
  body: "Tap Done when they're put away",
  firstAt: "20:00",                           // local time, daily
  repeatEveryMinutes: 30,                     // re-notify until done
  maxPerDay: 4,
  doneWhen: { collection: "done", id: "dishes-{date}" },        // done if this doc exists
  action: {                                                     // lock-screen button
    label: "Done",
    set: { collection: "done", id: "dishes-{date}", data: { choreId: "dishes", date: "{date}", at: "{now}" } },
  },
});
await lineform.reminders.markDone("dishes");        // cancels the rest of today; call after writing the doc
await lineform.reminders.remove("dishes");
const list = await lineform.reminders.list();
// Templates: {date} = local YYYY-MM-DD for the occurrence, {now} = ISO timestamp when the action runs.

// The app's own backend (server/index.ts, ADR-031): Lineform tells it who's calling
const res = await lineform.server.fetch("/leaderboard");      // or { method: "POST", body: JSON.stringify(…) }

// People (ADR-034). Lineform accounts are the sign-in; these open the shell's own screens, so the app learns only
// what the person chose and never sees anyone's connections.
const members = await lineform.members();       // [{ id, name, role, isYou, connection: 'you'|'connected'|'requested'|'incoming'|'none' }]
                                              // The people they can see: in "connections" apps, connections, requests and whoever
                                              // is behind something they can see, plus "findPeople". Suggested: `mutual`
const [sam] = await lineform.people.pick({ title: "Assign to" });   // [] if cancelled; include: "friends" also lists
                                                                  // Lineform friends to invite; they can be picked once they accept.
                                                                  // "connections" apps offer connections only
await lineform.people.open({ title, message }); // the drop-in people screen: requests, friends, Share and Stop sharing, Add people
await lineform.people.invite({ title, message });  // "Add people": people to add, or a link, code or QR code. → how many were invited
await lineform.people.connect(sam.id, { title, message });  // asks after a confirmation. → 'connected'|'requested'|'cancelled'
// Apps' own screens: act at once, and the shell shows a short notice ("Sharing with Sam in Picks").
await lineform.people.request(sam.id);          // → 'requested', or 'connected' if they'd asked you
await lineform.people.accept(sam.id); await lineform.people.decline(sam.id);
await lineform.people.disconnect(sam.id);       // in this app only ("shared" data stops being seen, both ways)
await lineform.people.requests();               // { incoming: [{ id, name, at }], outgoing } made in this app
await lineform.people.report(sam.id, { collection: "posts", id });  // the shell's report-or-block screen; the item is
                                              // optional. → { reported, blocked }
lineform.people.onChange(refresh);              // when people join, leave or connect, here or anywhere (useMembers refreshes)

// Groups ("sharing": "groups"): each with its own people and data. Data, members, live updates and the app's server all
// act inside the current group; nothing else in the app changes. (lineform.space and lineform.spaces are the old names.)
lineform.group;                                 // { id, name } (null in other apps)
await lineform.groups.list();                   // [{ id, name, role, people, current }], most recently opened first
const g = await lineform.groups.create("Our flat");
await lineform.groups.open(g.id);               // the app reloads in that group

// Shell
lineform.shell.home();                          // return to the library
lineform.shell.setTitle("Leg day");             // used by app switcher

// Live data (ADR-032): called when a collection changes anywhere (this app, someone else, the app's server)
const off = lineform.data.onChange("polls", refresh);

// Guests (ADR-047): null for someone with an account. On the web only
lineform.guest;                                 // { id, name, in, info }
await lineform.guest.setName("Ana");
await lineform.guest.enter({ pin: "482913" });  // to guests.enter in the app's server; throws its message, or the app starts again
await lineform.guest.leave();                   // the next person on this device starts fresh
item._guest;                                    // the guest who changed an item last: { id, name, link? }

// React helpers (sub-path import)
import { useGuest, useQuery, useLive } from "@lineform/sdk/react";   // useGuest re-renders when they say their name
// useQuery updates live by itself; useLive is for data read another way, like through the app's server
useLive(["polls", "votes"], refresh);
```
- Errors are thrown as `LineformError { code, message, status }`. Codes match the API error codes.
- The SDK keeps an in-memory cache keyed by query, used by `useQuery` for instant re-renders. Persistent
  caching is the shell's job, not the app's.
- **Dev mode:** if no shell responds to `hello` within 500 ms and the page is on `localhost`, the SDK connects to
  the CLI's dev harness (see `cli-mcp.md`).

## UI kit: `@lineform/ui` (ADR-026)
Native-feeling building blocks, allowed in every app and tree-shaken (apps that don't use it pay nothing):
`Screen` (a full-height column that never scrolls) and `Scroll` (the part of a screen that scrolls, taking the
space that's left). The builder's base styles keep the page itself from scrolling, so screens fit the phone; if an
app's content still overflows, `@lineform/sdk` lets the page scroll and logs a warning.
`Navigator`/`useNavigator` (screen stack with interactive edge-swipe back), `Sheet` (detents, flick to close) and
`SwipeRow` (swipe actions, full swipe runs the first), `Segmented`, `Toggle`, `Stepper`, `TabBar`, `PullToRefresh`
and `ToastProvider`/`useToast`. For guests: `AskName` (asks once what to call them) and `EnterCode` (asks for a PIN, or several `fields`, and
sends it to `guests.enter`). Gestures are pointer events; springs come from Motion's core
`animate()` (about 30 KB gzipped when used; Motion's React components would be 62 KB, so they aren't used). Inline
styles only (library code isn't scanned for Tailwind classes), themed with `--lineform-screen`, `--lineform-sheet`,
`--lineform-row` and `--lineform-accent`. While a `TabBar` is showing it sets `--lineform-tab-bar` (its height) so toasts and
other bottom-pinned pieces sit above it.

The builder also injects a base stylesheet (in the lowest cascade layer), sets the viewport
(`maximum-scale=1` stops zoom on focus), and returns warnings for webby patterns (`alert`/`confirm`,
`navigator.vibrate`, `localStorage`, links that open other pages, hover styles without active styles), which the
CLI prints.

## Library cards (ADR-029)
An app may have `src/card.tsx`: a React component that draws the small, non-interactive picture the library shows
for it. The builder wraps it, adds the app's Tailwind theme and packs it into one self-contained `card.html`
(imports: `react`, `@lineform/card` for types, `lucide-react`, `date-fns`, `clsx` and the app's own modules; not the
SDK). Its security policy allows no data calls (`connect-src 'none'`) and images only from the app's `connects`.
```tsx
import type { CardProps, Doc } from "@lineform/card";
export default function Card({ data, size, now, me }: CardProps<{ today: Doc<{ takenAt: string }> | null }>) {
  return <div className="grid h-full place-items-center bg-emerald-500 text-white">{data.today ? "Taken" : "Not yet"}</div>;
}
```
Shells inject `window.__lineformCardInput = { data, size, me, now }` (or send `{ lineformCardInput }` by message), render
it at 350×236 (`wide`) or 167×196 (`small`) with pointer events off, and wait for it to report
`{ ok: true }` (after images and fonts load) or an error (via `webkit.messageHandlers.card` on iPhone,
`parent.postMessage({ lineformCard })` elsewhere). The hub renders cards in one hidden web view and shows snapshots;
the web and desktop show them in sandboxed frames. A card that fails falls back to the app's snapshot. The library cuts a rounded notch from each card's bottom-right
corner for the app's icon (`CARD_NOTCH`: 52 points square on wide cards, 42 on small); card.html sets
`--lineform-card-notch` to it, and the Card tab draws it. `CardLayout` from `@lineform/card` lays a card out around
it: a main part on top and a `footer` in the strip beside the icon (the template uses it).

**Working on a card:** the web editor and desktop app have a **Card** tab next to the app preview, showing both sizes
from **test data** or **no data**, updated on every build, with errors. With Show on iPhone on, the library's preview
strip shows it too. New apps start with a working `src/card.tsx` and `card` block.

## Bridge protocol (v1)
Envelope (both directions):
```ts
type Msg = { v: 1; id: string; type: string; payload?: unknown; replyTo?: string };
```
| Type | Direction | Payload | Notes |
|---|---|---|---|
| `hello` | app → shell | `{ sdkVersion }` | SDK sends this on load |
| `init` | shell → app | `{ token, tokenExpiresAt, apiUrl, user, app, surface, theme: 'light'|'dark', safeArea: {top,right,bottom,left}, locale, space?, guest? }` | Sent in reply to `hello`. `space: { id, name }` only in "groups" apps. `guest: { in, info }` only for guests, on the web; while `in` is false, `token` is empty |
| `token.refresh` | app → shell | none | Reply: `{ token, tokenExpiresAt }` |
| `theme.changed` | shell → app | `{ theme }` | |
| `shell.home` | app → shell | none | |
| `shell.setTitle` | app → shell | `{ title }` | |
| `reminders.set` | app → shell | reminder rule (above) | Reply: `{ ok }`, or `permission_denied` if the person said no, to this app or to notifications |
| `reminders.markDone` | app → shell | `{ id, date? }` | `date` defaults to today |
| `reminders.remove` | app → shell | `{ id }` | |
| `reminders.list` | app → shell | none | Reply: `{ supported, permission, reminders }` |
| `device.location` | app → shell | none | Reply: `{ latitude, longitude, accuracy }`; needs `"device": ["location"]`. The shell asks the first time, for this app (ADR-046) |
| `haptics.impact` | app → shell | `{ style: 'light'|'medium'|'heavy'|'soft'|'rigid' }` | No reply. iPhone: UIKit haptics. Web: Android vibrate, else nothing |
| `haptics.notification` | app → shell | `{ type: 'success'|'warning'|'error' }` | No reply |
| `haptics.selection` | app → shell | none | No reply |
| `ui.dialog` | app → shell | `{ kind?: 'alert'|'sheet', title?, message?, buttons: [{ id, label, style?: 'default'|'cancel'|'destructive' }] }` (1–6 buttons) | Reply: `{ buttonId }` (null if dismissed). iPhone: UIAlertController. Web: a dialog drawn by the shell |
| `console` | app → shell | `{ level: 'log'|'info'|'warn'|'error', text }` | No reply. Sent only in previews (the SDK wraps console.*, ≤ 50 lines/s); shells show it in a console drawer, and the hub forwards phone previews' lines to `dev-build/console` |
| `photos.pick` | app → shell | `{ source: 'library'|'camera', multiple?, maxDimension? }` | Reply: `{ photos: [{ name, type, width, height, base64 }] }` ([] if cancelled). iPhone only (PHPicker / camera, resized JPEG); the SDK's `lineform.photos.pick()` uses a file input on the web |
| `ui.share` | app → shell | `{ text?, url? }` (http/https) | Reply: `{ completed }`. iPhone: share sheet. Web: `navigator.share`, else copies to the clipboard |
| `people.open` | app → shell | `{ title?, message? }` | Reply `{ changed }`. The drop-in people screen, in the app's color |
| `people.request`, `people.accept`, `people.decline`, `people.disconnect` | app → shell | `{ id }` | Done at once by the shell (no sheet), which shows a short notice. Replies `{ status }` (request, accept) or `{ ok }` |
| `people.pick` | app → shell | `{ title?, multiple?, include?: 'members'|'connections' }` | Reply: `{ people: [{ id, name }] }`, empty if cancelled. With `"connections"` it also lists friends outside the app with an Invite button (only if the person may invite); they aren't in the reply. "connections" apps offer only the person's connections. (The SDK sends `"connections"` for `include: "friends"`) |
| `people.invite` | app → shell | `{ title?, message? }` or none | Reply: `{ added }`, how many were invited. The shell's "add people" screen: friends to invite, or an invite link. In "connections" apps it has the *Share with each other* switch. Any member can use it, unless an older app sets `"invite": "admins"` |
| `people.connect` | app → shell | `{ id, title?, message? }` (someone in the app) | Reply: `{ status: 'connected'|'requested'|'cancelled' }`. The shell confirms first, then sends a connection request |
| `people.report` | app → shell | `{ id, item?: { collection, id } }` | Reply: `{ reported, blocked }`. The shell's report-or-block screen |
| `people.changed` | app → shell | none | No reply. People changed (the SDK heard `"*"` on the live channel); the shell checks for introductions to show |
| `spaces.open` | app → shell | `{ id }` | Reply `{ ok }`, then the shell reopens the app in that group (it must be one of the person's) |
| `guest.enter` | app → shell | `{ answers }` | Reply `{ ok }`, then the app starts again; or an error whose message is for the guest. The SDK sends the `guest.*` messages only when `init` had `guest`, so the iPhone hub never gets them |
| `guest.setName` | app → shell | `{ name }` | Reply `{ name }` |
| `guest.leave` | app → shell | none | Reply `{ ok }`, then the shell opens the link again |
| `guest.ended` | app → shell | none | No reply. The API answered `guest_ended`; the shell opens the link again |
| `ui.open` | app → shell | `{ url }` (http/https) | Reply: `{ opened }`. iPhone: the link's own app (universal links), else a Safari view over the hub, only for the app on screen. Web: a new tab, only from a tap. `lineform.ui.open(url)` falls back to the share sheet on hubs without it |
| `error.report` | app → shell | `{ message, stack, recorded }` | Sent for every uncaught error; the shell shows a notice. `recorded: false` means the app's own POST to `/v1/errors` failed, so the shell records it |

Transport:
- **Web:** `window.parent.postMessage(msg, "*")`. The shell accepts messages only when
  `event.source === iframe.contentWindow`, and posts back to that iframe window. A wildcard target is
  unavoidable with opaque origins and is safe because the shell checks `event.source`.
- **iOS:** see `ios.md`.

Unknown message types are ignored. Breaking changes bump `v`, and shells support `v` and `v-1`.
