# Building a Lineform app

A Lineform app is a small React, TypeScript and Tailwind app that opens full screen inside Lineform, on iPhone and the web.
Lineform provides the database, sign-in, sharing, hosting and an optional server, so there's nothing to set up or host.
`EXAMPLES.md` has three complete small apps, one per way of sharing. Start from whichever is closest.

## Four rules
1. Check that it works before saying it's done: that it builds (`check`), and what it looks like (`look`).
2. Ask the person before making a version live. Live is what everyone else sees.
3. Before that, tell them who will be able to see what people add.
4. Never ask for passwords or API keys in the chat. Keys go on the app's page in Lineform, under Connections.

## Commands
**With files on this computer** (there's a `lineform.mjs` in the folder; it needs only Node):
```sh
node lineform.mjs check                  # build it, list mistakes. Saves nothing
node lineform.mjs look                   # a picture of it at phone size (.lineform/look.png). Open it to see the app
node lineform.mjs look --tap "Add" --type "Milk" --tap "Save"   # use it first, in order. --dark for dark mode
node lineform.mjs preview                # http://localhost:4321: the app with test data, updating on every save. Keeps running
node lineform.mjs save "Add reminders"   # save a draft. Prints a link to try it
node lineform.mjs live                   # make the newest draft live
```
There's nothing to install: don't run `npm install` or add a dependency to a package.json. Types for the SDK, the kit, React and the app's npm packages, and every icon's name, are
in `.lineform/types`.

The folder is the person's own copy of the app. They can move it anywhere, and the commands still work from there.

**Connected to Lineform (MCP):** `deploy` saves a draft, `check_build` says whether it built and what the errors are, and
`promote` makes it live. The draft builds in the person's browser, so they need Lineform open.

## Files
Only these are part of the app: `lineform.json`, `index.html`, `src/**/*.{tsx,ts,jsx,js,css,json}` and
`server/**/*.{ts,js,json}`.
- `src/main.tsx` starts the app. Keep `import "@lineform/sdk"` in it: without it, Lineform assumes the app failed to start.
- `src/data.ts` is the data layer: types, hooks to read, functions to write. Screens call those, so keep data access there
  (or in `src/data/*.ts` as it grows).
- `src/App.tsx` has the screens, `src/card.tsx` the library card, `server/index.ts` the optional server.

The template is a small notes app that shows the pieces. Replace its screens, collections, server and card with your own.

## lineform.json
```jsonc
{
  "name": "Turns",           // up to 40 characters
  "icon": "repeat",          // a Lucide icon name
  "color": "#2563eb",
  "contains": [],            // what's in it that isn't for everyone: see Age rating
  "sharing": "groups",       // who "shared" means: see People and sharing
  "collections": {            // every collection the app reads or writes must be here
    "chores": { "access": "shared", "edit": "anyone" },
    "notes": { "access": "private" }
  }
}
```
**Age rating.** Always set `contains`, honestly, and check it again when the app changes. Lineform works out the rating from it and keeps younger
people out. Without it, people under 18 can't open the app unless they own it.

| In `contains` | When the app is about it or shows it often, not for a passing mention | Ages |
|---|---|---|
| nothing: `[]` | none of these | 13+, everyone on Lineform |
| `"medical"` | medicine, treatment or diagnosis (tracking doses counts; a step counter doesn't) | 16+ |
| `"mature"` | real crimes, war, trauma, or other upsetting subjects | 16+ |
| `"alcohol"` | alcohol, tobacco or drugs | 18+ |
| `"sexual"` | sexual content or nudity, not explicit | 18+ |
| `"violence"` | realistic violence | 18+ |
| `"gambling"` | betting without real money | 18+ |
| `"dating"` | meeting people to date | 18+ |

If people add their own content, go by what the app is for. Never build, at any age: pornography, betting with real money, selling drugs or
weapons, gore meant to shock, or anything that encourages people to hurt themselves or others. Tell the person which rating their app got.

Collection names: lowercase letters, digits and `_`, starting with a letter. Each says who sees its items, and Lineform
checks it on every read and write:

| | Who sees an item |
|---|---|
| `"access": "private"` | only the person who added it. Not the owner, and not the app's server unless you add `"serverReads": true` |
| `"access": "shared"` | everyone in the app (or their group, or their connections) |
| `"access": "sent"` | the person who added it and the people they send it to |
| `"access": "collect"` | the person who added it, and admins. For forms and sign-ups |
| `"access": "readonly"` | everyone; only admins write |
| `"on": "photos"` (instead of `access`) | whoever sees the item it's on, like a comment on a photo |

People change only what they added (admins can change anything `shared`, except in "connections" apps). `"edit": "anyone"`
on a `shared`, `sent` or `on` collection lets anyone who sees an item change it, like ticking off someone else's chore.
`"write": "server"` means only the app's server adds, changes and deletes items, for scores, votes or anything with rules. Not even the
owner can from the app.
**Privacy.** Before they join, people see who can see what they add, written by Lineform from this file. Keep things as private as the app allows:
use `private` unless others need to see it. Each item keeps the rule it was saved under, so making a collection `shared` later never shows older
items, and everyone is asked before they open that version. `"serverReads": true` on a `private` or `sent` collection lets the app's server read
everyone's items, not just the caller's. Add it only if the app needs it, like counting secret votes, and tell the person why.
For an app made for one other person, don't add them as a member: **Give someone their own copy** on the app's page makes a link to a copy of
their own, which its maker isn't in.

## Data
```ts
import { lineform } from "@lineform/sdk";
import { useLineform, useLive, useQuery } from "@lineform/sdk/react";

const { ready, error } = useLineform();                    // wait for ready before using lineform.user
lineform.user;                                             // { id, displayName, picture }: both null if they don't share them
lineform.app.role;                                         // "owner" | "admin" | "member" | "guest"

// Read in components. Live: re-renders whenever anyone changes the collection.
const { data, loading, error } = useQuery<{ name: string; at: string }>("chores", { orderBy: "at" });

// Write
const note = await lineform.data.insert("notes", { text: "Buy dish soap" });  // → the fields plus id, ownerId, createdAt, updatedAt
await lineform.data.set("done", "dishes-2026-12-25", { choreId: "dishes" });  // create or replace, with your own id
await lineform.data.update("notes", note.id, { done: true });                 // change some fields
await lineform.data.increment("chores", "dishes", { timesDone: 1 });           // add to numbers; every one counts
await lineform.data.remove("notes", note.id);

const page = await lineform.data.query("done", {
  where: { choreId: "dishes", date: { gte: "2026-12-01" }, by: { in: ["dishwasher", "hand"] } },
  orderBy: "-createdAt",                                 // field, or -field for newest first
  limit: 50,                                             // at most 100; page.nextCursor for more
});                                                      // page.items has the documents
useLive(["chores", "done"], refresh);                    // for data read another way, like through the server
```
- Conditions: a plain value means equal, or `ne`, `gt`, `gte`, `lt`, `lte`, `in`.
- **When people act at once:** changes to different fields both stay. Use `increment` for anything counted (the item has to exist), never read, add and save. For "first
  one gets it", `update(…, { takenBy }, { ifUnchanged: item.updatedAt })` throws code `"changed"` if someone was faster, and
  `set(…, { ifMissing: true })` throws `"exists"` if the id is taken. Tell the person and show the new state.
- Items are JSON objects up to 64 KB. `id`, `ownerId`, `createdAt`, `updatedAt` and names starting with `_` are reserved.
- **Items outlive versions.** Old items keep their old fields when the code changes, so handle missing ones.
- No localStorage or IndexedDB: they don't sync, and on the web they aren't kept.
- Use the person's own date for days: `format(new Date(), "yyyy-MM-dd")` from `date-fns`.
- Change the screen first and save in the background; put it back if saving fails.

## Imports
**These come with Lineform; use them first:** `react`, `react-dom`, `@lineform/sdk`, `@lineform/sdk/react`, `@lineform/ui`, `lucide-react`, `date-fns`,
`clsx`, `recharts`, `zod`, `zod/mini`. Prefer `zod/mini` (`zod` adds about 440 KB), and call `z.config({ jitless: true })` in the app. `recharts`
adds about 240 KB, so use it only for real charts.

**Any other npm package works too, when the app needs one** (a map, 3D, drag and drop, markdown). Import it by name and build: nothing to install.
- The newest version is used and kept in `lineform.lock.json`, which the build writes. Don't edit or delete that file.
- For a certain version, add it to `lineform.json`: `"packages": { "three": "0.180.0" }`.
- `check` says how much each package adds. Everyone downloads it with the app, so import only the parts you use.
- Packages made for Node don't work (databases, files, servers), and the build says so. `eval` is blocked.
- **WebAssembly, web workers, audio and video work**, so an app can read text in a photo, open PDFs or run a small model, on the device. Keep heavy work in a
  worker so the screen stays smooth: `new Worker(new URL("./count.ts", import.meta.url), { type: "module" })`. The file is TypeScript in `src/` and can import.
- When a library wants the address of its worker, `.wasm` or model, import it with `?url`, don't use a CDN: `import wasm from "some-lib/engine.wasm?url"`.
  The app and all its files can be 10 MB, and one file 5 MB.
- Be sure a package exists and is the one you mean before importing it. Don't add one for what a few lines or the list above can do.
- `src/card.tsx` and `server/` can't use them, only their own short lists.

## Screens
- **It's a phone app, not a web page.** The screen is about 390 by 844 points, held in one hand, opened from an icon by someone who
  already knows what it's for. Hero banners, taglines, feature cards and small labels above headings belong to web pages. The first
  screen is the thing they came to do.
- **The page never scrolls.** Each screen fits the phone, and only the long part (a feed, a history) scrolls in its own area.
  Use `<Screen>` (a full-height column) with `<Scroll>` (takes the space that's left), from `@lineform/ui`.
- People use this on a phone: large tap targets, `active:` styles instead of `hover:`, an empty state that says what to do.
- Give the app its own look: colors, type and icon that fit its subject. Tailwind v4; theme colors go in `@theme` in `src/index.css`.
- **Top-right corner:** on iPhone Lineform puts the app's icon there. Either start below that row
  (`padding-top: max(24px, var(--lineform-capsule-height, 0px))`) or give your top row
  `padding-right: var(--lineform-capsule-width, 0px)`. The kit's `Navigator` already does.
- **The kit (`@lineform/ui`)** has iOS physics and haptics built in. Use it instead of hand-built gestures and controls:
  ```tsx
  import { Navigator, useNavigator, Sheet, SwipeRow, Segmented, Toggle, Stepper, PullToRefresh, ToastProvider, useToast, TabBar, TAB_BAR_SPACE } from "@lineform/ui";
  // Screens that slide in, with a back button. With it, set body { padding-top: 0 }
  <div style={{ height: "100dvh" }}><Navigator title="Home"><Home /></Navigator></div>
  const nav = useNavigator(); nav.push(<Detail id={id} />, { title: "Detail" }); nav.pop();
  // Bottom sheet; detents are fractions of the screen
  <Sheet open={open} onClose={() => setOpen(false)} detents={[0.5, 0.9]} label="Edit">…</Sheet>
  // Swipe left for actions; a full swipe runs the first
  <SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: remove }]}>…</SwipeRow>
  <Segmented value={v} onChange={setV} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }]} />
  <Toggle checked={on} onChange={setOn} label="Reminders" />
  <Stepper value={n} onChange={setN} min={0} max={10} label="Servings" />
  <PullToRefresh onRefresh={reload}>…</PullToRefresh>
  const toast = useToast(); toast("Deleted", { action: { label: "Undo", onAction: restore } });  // inside <ToastProvider>
  <TabBar tabs={[{ id: "home", label: "Home", icon: <House /> }]} value={tab} onChange={setTab} />  // pad content with TAB_BAR_SPACE
  ```
  Theme it with `--lineform-screen`, `--lineform-sheet`, `--lineform-row` (backgrounds), `--lineform-accent`, `--lineform-thumb`, `--lineform-switch`.
- Dark mode: with your own dark colors, also set `:root { color-scheme: light dark }`, or the kit and the text boxes stay light.
- Text isn't selectable by default. Add `select-text` to text people may want to copy.

## The phone's own features
- **Dialogs:** `alert` and `confirm` are blocked. `await lineform.ui.dialog({ kind: "sheet", title, message, buttons: [{ id: "delete",
  label: "Delete", style: "destructive" }, { id: "cancel", label: "Cancel", style: "cancel" }] })` gives the tapped id, or null.
- **Haptics:** `lineform.haptics.impact("light" | "medium" | "heavy")`, `.notification("success" | "warning" | "error")`, `.selection()`.
  Sparingly; the kit's controls already have them.
- **Share sheet:** `await lineform.ui.share({ text, url })`.
- **Links out:** `await lineform.ui.open(url)`, from a tap. `target="_blank"` and `window.open` are blocked.
- **Photos:** `await lineform.photos.pick({ camera: true, multiple: true })`, from a tap, gives `File`s. Don't use a file input.
- **Location:** `"device": ["location"]` in lineform.json, then `await lineform.location.get()` gives `{ latitude, longitude }`. It can throw
  (`permission_denied`, `location_unavailable`), since the person is asked whether this app may have it: offer a way to type a place.

## Other sites and services
Everything not listed in lineform.json is blocked. People can see the list.
- **No key needed** (OpenStreetMap, weather): `"connects": ["api.example.com", "*.tile.example.org"]`, then plain `fetch`. Images too.
- **With a key:** `"services": { "maps": { "url": "https://maps.googleapis.com/maps/api", "key": { "query": "key" } } }` (or
  `"key": { "header": "Authorization", "prefix": "Bearer " }`), then `await lineform.services.fetch("maps", "/place/nearbysearch/json?…")`.
  The owner adds the key on the app's page. Until then calls answer 409 `missing_key`: show a friendly message.
- **Another Lineform app's data:** that app lists `"exports": { "events": "read" }` (`shared` or `readonly` only); this one lists its id in
  `"reads"` and calls `lineform.apps.read(appId, "events", { orderBy: "-createdAt" })`.

## People and sharing
People never sign up inside an app: their Lineform account is the sign-in, and `lineform.user` is always there. (For people without
one, see Guests.) Lineform
keeps who's in the app, their groups and who's connected with whom, and shows the invite and people screens. It checks
every read and write, so queries return only what the person may see: don't filter for permission in the app.

**`"sharing"` in lineform.json says who `shared` means:**

| `"sharing"` | `shared` items are seen by | For |
|---|---|---|
| `"everyone"` (default) | everyone who has the app | polls, a club, a feed for five friends |
| `"groups"` | the people in your group; each group has its own people and data | a household, a team, a trip |
| `"connections"` | you and the people you're connected with **in this app** | social apps, messaging |

An app that's just for one person needs no setting: make its collections `private`.

**Comments and replies** go in a collection with `"on"`. Whoever sees the item sees everything on it, and deleting it
deletes them. It can chain (likes on comments on photos):
```ts
// "photos": { "access": "shared" }, "comments": { "on": "photos" }
await lineform.data.insert("comments", { text }, { on: photo.id });
const { data: comments } = useQuery("comments", { where: { on: photo.id } });   // each has .on
```
**Messages** use `"sent"`, with the messages themselves on the chat:
```ts
// "chats": { "access": "sent" }, "messages": { "on": "chats" }
const people = await lineform.people.pick({ title: "New chat", multiple: true });   // [] if cancelled
const chat = await lineform.data.insert("chats", { title }, { to: people.map((p) => p.id) });   // .to lists them
await lineform.data.insert("messages", { text }, { on: chat.id });
```
You can send to connections (in a "connections" app), your group, or anyone in an "everyone" app; others are refused with a 403.
The author changes who it's sent to with `update("chats", chat.id, {}, { to: [...] })`. Anyone else can only take
themselves off, by passing the list without them.

**Getting connected** ("connections" apps only): sharing the app connects the two people unless either turns that off, an
invite link or QR code connects people who already have it, and people can ask each other inside the app. Connections
don't pass along: if you share with Joe and Joe shares with Eva, you and Eva aren't connected. Lineform's
screens never say "connected" to people: they say Share, Sharing with Sam and Stop sharing. Do the same in yours, or use
your app's own word ("your circle"). "Friends" means Lineform friends, which are something else.

**Finding people** ("connections" apps): `useMembers()` and Lineform's screens show only the person's connections and requests,
and whoever is behind something they can see (a comment on a photo). Don't expect the whole app. Add
`"findPeople": "suggestions"` to lineform.json for connections of connections too (those have `mutual`, how many people in common),
or `"everyone"` for the full list. Only turn these on if the person you're building for asks for it. An "everyone" app can
hide its list with `"findPeople": "none"`.

**Blocking and reporting** are built in: Lineform's people screen has both on every person, and queries already leave out
people who blocked each other (except in what a group shares). In apps where people see posts or messages from others, put
Report in the item's menu: `await lineform.people.report(post.ownerId, { collection: "posts", id: post.id })`. Reports go to
the app's owner and admins, on their Requests page.

**People screens,** from least work to most control:
- **Lineform's screen:** `lineform.people.open()` shows the people they can see, requests to answer (in "connections" apps) and Add people.
  `lineform.people.invite()` opens just Add people. Every app that's shared should have a button for one of these.
  People invited there are in the app once they accept, so don't expect them in `lineform.members()` right away.
- **In your words:** they take `{ title, message }` and use your app's color:
  `lineform.people.open({ title: "Your circle", message: "Share with people to see each other's picks." })`.
- **Your own screen:** `const people = useMembers()` (or `await lineform.members()`) gives
  `[{ id, name, role, isYou, connection }]` (someone who doesn't share their name with the app is "Someone"), where `connection` is `"you"`, `"connected"`, `"requested"` (you asked),
  `"incoming"` (they asked) or `"none"`, and `id` matches documents' `ownerId`. It refreshes by itself. Call
  `await lineform.people.request(id)`, `accept(id)`, `decline(id)` and `disconnect(id)`; Lineform shows a short notice.
  Always include a way to stop sharing (`disconnect`).
- **Pictures:** each person has `picture` (also `lineform.user.picture`): an address for an `<img>`, or null or missing. Always
  fall back to their initial: `p.picture ? <img src={p.picture} alt="" className="size-9 rounded-full object-cover" /> :
  <span className="grid size-9 place-items-center rounded-full bg-black/10 font-semibold">{p.name[0]}</span>`.
- **Lineform friends** are separate from connections in your app, and your app isn't told about them.
- **Choosing someone** ("Assign to", "Send to"): `const [who] = await lineform.people.pick({ title: "Assign to" })`.

**Groups:** the first time someone opens the app they get a group of their own, and the app only ever sees the current
group (data, members, live updates, `ctx.data`). `lineform.group` is `{ id, name }`; offer a switcher with
`await lineform.groups.list()` (`[{ id, name, people, current }]`), `await lineform.groups.create(name)` and
`await lineform.groups.open(id)` (reloads the app there). `lineform.people.invite()` invites to the current group, or shares
the app so the other person gets a group of their own. See Turns in EXAMPLES.md.

**When these don't fit** (each post picks its own audience, public and private accounts), keep the data `private` and let
the app's server decide who gets what, using `ctx.people.connections(id)` if you want Lineform's connections, or your own
collections if you don't. Leave out `ctx.people.blocked(id)`, which such rules have to do themselves.

Older apps may use `"together"`, `"spaces"`, `"circles"`, `"friends"`, `lineform.space(s)` and `ctx.space(s)`: the old names of
`"everyone"`, `"groups"`, `"connections"` (for both `"circles"` and `"friends"`), `lineform.group(s)` and `ctx.group(s)`.

## Guests: a link that opens without an account
For cleaners marking what's low, an RSVP, a menu. The owner makes the links on the app's page (**Guest links**), can give each a code, and turns
them off there: don't build that. Apps rated 16+ or 18+ can't have them, since nobody knows a guest's age. The app says what guests may do. Nothing, unless a collection has `"guests"`:
```jsonc
"items":   { "access": "shared", "guests": { "see": true, "change": ["low"] } },  // see all, change only `low`
"rsvps":   { "access": "collect", "guests": { "add": true } },                     // send one in; they see and change only their own
"costs":   { "access": "shared" }                                                  // closed to guests
```
`add` lets them add items, and change and delete those. `"change": true` means every field.
```tsx
const guest = useGuest();                    // from @lineform/sdk/react: { id, name, in, info }, or null for someone with an account
if (guest) return <CleanerScreen />;         // a simpler screen: hide what they can't do, and don't query what's closed to them (403)
<AskName title="Who's cleaning today?" optional />   // from @lineform/ui: asks once, and shows nothing after that
item._guest                                  // the guest who changed an item last: { id, name, link }. Missing if someone with an account did
```
- **Your own way in** (a PIN each, a booking number): `"guests": { "enter": "server" }` at the top level of lineform.json, a screen, and a server function.
  Guests start with `guest.in` false and no data; when `enter` accepts, the app starts again with them in.
  ```tsx
  if (guest && !guest.in) return <EnterCode name="pin" label="Your PIN" digits />;   // or fields={[{ name: "booking", label: "Booking number" }, …]}
  ```
  ```ts
  guests: {
    async enter({ answers, link }, ctx) {   // in server/index.ts
      const { items: [c] } = await ctx.data.query("cleaners", { where: { pin: answers.pin ?? "" } });
      return c ? { id: c.id, name: c.name, info: { house: c.house }, hours: 12 } : { error: "That PIN isn't right" };
    },
  }
  ```
  `id` makes them the same guest on any phone; `info` is what the app should know (`guest.info`, `ctx.guest.info`). Lineform limits wrong tries; use 6 digits
  or more, not passwords. When you remove someone or change their PIN, also call `await ctx.guests.signOut(id)`, or they stay in on phones they're already on.
- Guests' `lineform.server.fetch` calls go to `guests: { requests: route({ … }) }`, with `ctx.guest` and no `ctx.user`. Never to `requests`.
- **Links get passed on, and the app's code loads before `enter`:** keep door codes and secrets out of the code and out of what guests can see.
- Guests have no reminders, location, `services`, or list of people. A name from `<AskName>` is whatever they typed.
- To try it, the app's page has **Try as a guest** for a draft, with test data.

## Backend (`server/index.ts`, optional)
Code here runs on Lineform's servers, in its own sandbox, never on people's phones. Use it for what the app can't or
shouldn't do itself: totals or rules across everyone's data, checks before saving, work with keys.
```ts
import { route, type Server } from "@lineform/server";

export default {
  requests: route({
    // Mark a chore done for today: once, by the person who did it.
    "POST /chores/:id/done": async (request, ctx) => {
      if (!ctx.user) return new Response("Sign in", { status: 401 });
      const chore = await ctx.data.get("chores", ctx.params.id!);
      if (!chore) return Response.json({ message: "That chore is gone" }, { status: 404 });
      const { date } = await request.json();
      return Response.json(await ctx.data.set("done", `${chore.id}-${date}`, { choreId: chore.id, date }, { as: ctx.user.id }));
    },
  }),
} satisfies Server;
```
From the app: `const res = await lineform.server.fetch("/chores/dishes/done", { method: "POST", body: JSON.stringify({ date }) })`.
- `ctx.user` is who called (`{ id, name, role }`), verified by Lineform. `ctx.params` holds `:name` parts of the path.
  In `"sharing": "groups"` apps, `ctx.group` is the caller's group (`{ id }`) and `ctx.data` stays inside it.
- **Your own sharing rules:** `ctx.members()`; `ctx.groups.list/create/add/remove/rename`
  (a group per project, moving people between groups); `ctx.invites.create({ code: true, needsApproval: true })`
  (join with a code people type on their People page, "ask to join"), then `ctx.invites.requests()` and
  `approve(id)`/`decline(id)`; `ctx.people.connect(a, b)` (Lineform tells them both), `ctx.people.connections(id)`
  and `ctx.people.blocked(id)` (who to keep apart from someone; don't tell them). People only join through invites they
  accept, and it all shows in Lineform's own People pages.
- `ctx.data` has `get`, `query`, `count`, `aggregate`, `insert`, `set`, `update`, `increment`, `remove`, `batch`. It acts as the app: it sees
  what's shared, and in `private` and `sent` collections only what the caller can see, unless the collection has `"serverReads": true` (without it,
  scheduled jobs and webhooks find nothing there). Check `ctx.user` before doing things for someone.
  When returning documents to someone, read with `ctx.data.as(ctx.user.id)` (`get`, `query`, `count`): only what they
  may see. Writes also take `{ on: id }` and `{ to: [ids] }`. Pass `{ as: ctx.user.id }` to `insert`/`set` so the document belongs to that person; otherwise it belongs to the
  app's owner. Collections must still be declared in lineform.json.
- **Totals:** `await ctx.data.aggregate("done", { where, groupBy: "ownerId", sum: "minutes" })` → `[{ by: { ownerId }, count, sum: { minutes } }]`,
  biggest count first, over every item. Also `avg`, `min`, `max`. Never add up one page of `query`.
- **All or nothing:** `await ctx.data.batch([{ set: "done", id, data, as: ctx.user.id, ifMissing: true }, { increment: "chores", id: choreId, by: { timesDone: 1 } }])`,
  up to 50 writes (`insert`, `set`, `update`, `increment`, `remove`), each item once. A condition that isn't met saves nothing and throws `Conflict`
  (from `@lineform/server`; `code` is `"changed"` or `"exists"`). Uncaught, the app gets a 409.
- `fetch` works for hosts in `connects`, and for a declared service's URL: fetch it directly (e.g.
  `fetch("https://www.omdbapi.com/?i=tt7660850")`) and Lineform adds the owner's key on the way out, so the key never
  appears in code. Until the owner sets it, those calls answer 409 `missing_key`.
- Server imports: `@lineform/server`, `zod`, `date-fns`. No React, SDK or DOM.
- Previews and saved drafts run the server against test data.
- `console.log` in the server shows in the preview's console, on the app's page, and with `node lineform.mjs logs` (`--drafts` for
  previews and drafts). Errors it throws are recorded there and as the app's problems.
- Keep each request quick (about 50 ms of CPU at most; waiting on data doesn't count).
- **Webhooks:** `hooks: route({ "POST /dishwasher": async (request, ctx) => … })` next to `requests` answers
  `https://<lineform site>/hooks/<app id>/dishwasher` (the app's page shows the address), always in the live version. Anyone can call it and `ctx.user`
  is null, so check the sender first: `if (request.headers.get("x-key") !== (await ctx.secret("dishwasher_key"))) return new Response("No", { status: 401 });`.
- **Secrets:** list names in lineform.json, `"secrets": ["dishwasher_key"]`. The owner sets the values on the app's page; `ctx.secret(name)` reads
  one, and throws until it's set. Never put a value in code, and never send one to the app. For an API key, prefer `services`.
- **Scheduled jobs:** `"schedules": { "weekly-tally": { "cron": "0 9 * * 1", "timezone": "America/New_York" } }` in lineform.json (a plain
  `"0 9 * * 1"` means UTC; numbers only, every 5 minutes at most, 10 jobs), and `schedules: { "weekly-tally": async (ctx) => { … } }` in the
  server. They run once the version is live. To try one, the app's page has **Try with test data**. Ask the person which time zone they mean.
- In `"sharing": "groups"` apps, webhooks and jobs start outside every group: `const g = await ctx.inGroup(groupId)`, then `g.data`, `g.members()`.

## Reminders (iPhone)
Daily notifications that repeat until something is done, with a button on the lock screen. The hub schedules them;
on the web `lineform.reminders.supported` is false and the calls do nothing.
```ts
await lineform.reminders.set({
  id: "dishes",                                          // a-z, 0-9 and -, unique within the app
  title: "Your turn: dishes",
  body: "Tap Done when they're put away",
  firstAt: "20:00",                                      // local time, every day
  repeatEveryMinutes: 30,                                // again until done
  maxPerDay: 4,
  doneWhen: { collection: "done", id: "dishes-{date}" }, // done once this document exists
  action: { label: "Done", set: { collection: "done", id: "dishes-{date}", data: { choreId: "dishes", date: "{date}" } } },
});
await lineform.reminders.markDone("dishes");               // after the app writes the document itself
await lineform.reminders.remove("dishes");
```
`{date}` is the local date of that day's reminder and `{now}` the time the button was tapped. Use ids you choose
(`set` with `dishes-{date}`) so the reminder can tell when it's done.

## Library card (optional, recommended)
The hub's library shows each app as a card: a small, non-interactive picture, like a widget. Without one it shows a
snapshot of the app's last screen. A card shows the one thing that matters right now, visually: whose turn it is
tonight, what's overdue, the latest message, stores on a map. You draw it, in `src/card.tsx`, with React and Tailwind (your
`src/index.css` theme applies):
```tsx
import { CardLayout, type CardProps, type Doc } from "@lineform/card";

export default function Card({ data, size, now, me }: CardProps<{ dishes: Doc<{ date: string }> | null }>) {
  return (
    <CardLayout className={data.dishes ? "bg-teal-600 text-white" : "bg-zinc-100"} footer={<span className="text-sm">Dishes · 8 pm</span>}>
      <div className="grid flex-1 place-items-center text-4xl font-bold">{data.dishes ? "Done" : "Not yet"}</div>
    </CardLayout>
  );
}
```
and declare the data it reads in lineform.json (at most 5 queries; `{date}` is today's local date, `{me}` the viewer;
`{ "members": true }` gives everyone's `{ id, name, isYou }`):
```jsonc
"card": { "data": { "dishes": { "collection": "done", "id": "dishes-{date}" }, "today": { "collection": "done", "where": { "date": "{date}" } } } }
```
- Sizes: `size` is `"wide"` (350×236, the app used last) or `"small"` (167×196). Fill the whole frame
  (`h-full`, your own background); the library rounds the corners. Design for both.
- **Use `CardLayout`.** The library cuts a rounded notch from the bottom-right corner and puts your app's icon in
  it (52×52 on wide cards, 42×42 on small). `CardLayout` gives you a main part on top (a flex column; your content
  goes in it) and a `footer` line in the strip beside the icon, centered on it: a caption, a time, a row of dots.
  Props: `className` (background, text color), `padding` (points, default 16), `footer`.
- Full-bleed pictures (a map, a photo) can skip `CardLayout` and let the notch cut into the picture; keep anything
  important out of the corner with `var(--lineform-card-notch)` (e.g. `right-[var(--lineform-card-notch)]`).
- It's a picture: nothing can be tapped, no state, no effects. It gets its data passed in; it can't call the SDK or
  fetch. Images (photos, map tiles) only from hosts in `connects`.
- Imports: `react`, `@lineform/card` (types and `CardLayout`), `lucide-react`, `date-fns`, `clsx`, and your own plain modules.
- Each query gives at most 20 documents (`limit`).
- Handle no data (`null`, `[]`): show an inviting empty state, not a blank card.
