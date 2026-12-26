# Building a Euclid app

This is a Euclid app: a small React + TypeScript + Tailwind web app that runs inside the Euclid hub (iPhone) and
web shell. Euclid provides data storage, sign-in and hosting. When the app needs logic on a server, it goes in
`server/index.ts` (see "Backend" below); Euclid runs it, so there's still nothing to host.

## Keep `import "@euclid/sdk"` in src/main.tsx
It connects the app to the Euclid shell. Without it, the shell assumes the app failed to start.

## Files that matter
Only these are deployed: `euclid.json`, `index.html`, `src/**/*.{tsx,ts,jsx,js,css,json}` and
`server/**/*.{ts,js,json}`. The entry point is
`src/main.tsx`. Other files (package.json, tsconfig.json, this file) stay local.

The template is set up the way apps should be: `src/data.ts` is the app's data layer (its collections' types, hooks
to read and functions to write), and screens like `src/App.tsx` only call those. Keep data access in `src/data.ts` (or
`src/data/*.ts` as it grows) rather than scattered through components. The template shows both a `private`
collection (`notes`) and a `shared` one (`board`, with who wrote each note); rename or remove them to fit the app.

## euclid.json
```jsonc
{
  "name": "My App",          // ≤ 40 chars
  "icon": "sparkles",        // a lucide icon name (repeat, book-open, dumbbell…); the hub draws it as the app icon
  "color": "#2563eb",
  "collections": {            // every collection the app reads or writes must be declared
    "notes": { "access": "private" },
    "board": { "access": "shared" }
  }
}
```
Collection names: lowercase letters, digits and `_`, starting with a letter. Access modes:
- `private`: each user sees only their own documents.
- `shared`: all members read everything; members change their own; admins change anything.
- `collect`: members create and see their own; admins see and change everything (forms, submissions).
- `readonly`: everyone reads; only admins write.

## Talking to the outside world (no permission prompts; people see the list in the app's info)
- **Public APIs without a secret key** (OpenStreetMap, open weather/transit data): list the hostnames in
  `"connects": ["api.example.com"]` and call them with plain `fetch`. Anything not listed is blocked by the app's
  security policy. Add `"*.example.com"` for subdomains (map tiles). Images from those hosts work too.
- **APIs that need a secret key** (Google Maps, most paid APIs): never put keys in code. Declare
  `"services": { "maps": { "url": "https://maps.googleapis.com/maps/api", "key": { "query": "key" } } }` (or
  `"key": { "header": "Authorization", "prefix": "Bearer " }`) and call
  `await euclid.services.fetch("maps", "/place/nearbysearch/json?location=...")`. It returns the API's own
  `Response`. The owner pastes the key once on the app page (Connections). Until then calls fail with a 409
  `missing_key` JSON error: show a friendly message.
- **Another Euclid app's data**: that app must list the collection in `"exports": { "events": "read" }` (only
  `shared` or `readonly` collections). This app lists its id in `"reads": ["<app id>"]` and calls
  `euclid.apps.read(appId, "events", { orderBy: "-createdAt" })`. Apps with the same owner just work; otherwise that
  app's owner allows this one on their app page.
- **Location**: add `"device": ["location"]`, then `const { latitude, longitude } = await euclid.location.get()`.
  It can throw (`permission_denied`, `location_unavailable`); offer a way to type a place instead.

## Backend (`server/index.ts`, optional)
Code here runs on Euclid's servers, in its own sandbox, never on people's phones. Use it for what the app can't or
shouldn't do itself: totals or rules across everyone's data, checks before saving, work with keys. The template's
`GET /stats` counts every note, which no phone can do because notes are private.
```ts
import { route, type Server } from "@euclid/server";

export default {
  requests: route({
    // Who has done how many chores lately, so the app can say whose turn is fair.
    "GET /tally": async (request, ctx) => {
      const page = await ctx.data.query("done", { where: { date: { gte: "2026-12-01" } }, limit: 100 });
      const counts: Record<string, number> = {};
      for (const d of page.items) counts[d.ownerId] = (counts[d.ownerId] ?? 0) + 1;
      return Response.json(counts);
    },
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
From the app: `const res = await euclid.server.fetch("/tally")` (or `{ method: "POST", body: JSON.stringify(…) }`).
- `ctx.user` is who called (`{ id, name, role }`), verified by Euclid. `ctx.params` holds `:name` parts of the path.
  In `"sharing": "spaces"` apps, `ctx.space` is the caller's space (`{ id }`) and `ctx.data` stays inside it.
- **Custom sharing rules without your own tables:** `ctx.members()`; `ctx.spaces.list/create/add/remove/rename`
  (a space per project, moving people between spaces); `ctx.invites.create({ code: true, needsApproval: true })`
  (join with a code people type on their People page, "ask to join"), then `ctx.invites.requests()` and
  `approve(id)`/`decline(id)`; `ctx.people.connect(a, b)` and `ctx.people.connections(id)`. People only join through invites they accept, and it all
  shows in Lineform's own People pages.
- `ctx.data` has `get`, `query`, `count`, `insert`, `set`, `update`, `remove`. It acts as the app: it sees and can
  change every document in the app, whatever the access mode, so check `ctx.user` before doing things for someone.
  Pass `{ as: ctx.user.id }` to `insert`/`set` so the document belongs to that person; otherwise it belongs to the
  app's owner. Collections must still be declared in euclid.json.
- `fetch` works for hosts in `connects`, and for a declared service's URL: fetch it directly (e.g.
  `fetch("https://www.omdbapi.com/?i=tt7660850")`) and Euclid adds the owner's key on the way out, so the key never
  appears in code. Until the owner sets it, those calls answer 409 `missing_key`.
- Server imports: `@euclid/server`, `zod`, `date-fns`. No React, SDK or DOM.
- Drafts run their server against test data, like the app. The editor's live preview doesn't run the server yet:
  save a draft and try it.
- Keep each request quick (about 50 ms of CPU at most; waiting on data doesn't count).
- Webhooks and scheduled jobs are coming; don't add them yet.

## Feel native (people use these apps on iPhones)
- **Haptics:** `euclid.haptics.impact("light" | "medium" | "heavy")` when something physical happens (marking done,
  snapping into place), `euclid.haptics.notification("success" | "warning" | "error")` for outcomes,
  `euclid.haptics.selection()` for changing a choice. Use them sparingly.
- **Dialogs:** never `alert`/`confirm` (blocked). Use `await euclid.ui.dialog({ kind: "sheet", title, message,
  buttons: [{ id: "delete", label: "Delete", style: "destructive" }, { id: "cancel", label: "Cancel", style: "cancel" }] })`,
  which resolves to the tapped button's id (null if dismissed). It's a real iOS alert or action sheet on iPhone.
- **Sharing:** `await euclid.ui.share({ text, url })` opens the share sheet.
- **Links out:** `await euclid.ui.open(url)` (from a tap) opens a website or Google Maps, in its own app if there is one.
  `<a target="_blank">` and `window.open` are blocked.
- **Photos:** `const files = await euclid.photos.pick({ camera?: true, multiple?: true })` (from a tap) gives `File`s:
  the native picker or camera on iPhone, resized; a file picker on the web. Don't use `<input type="file">`.
- **Top-right corner:** on iPhone the hub shows your app's icon (tap: menu and back to the library; hold: switch apps) in
  the top-right of the row under the status bar. Keep it clear: either start content below that row
  (`padding-top: max(24px, var(--euclid-capsule-height, 0px))`) or give your top row
  `padding-right: var(--euclid-capsule-width, 0px)`. Both are 0 on the web. `@euclid/ui`'s Navigator already handles it.
- Prefer optimistic updates: change the screen first, save in the background, and put it back if saving fails.
- **Building blocks (`@euclid/ui`):** use these instead of hand-building gestures. They have iOS physics and
  haptics built in. Style your own content with Tailwind; theme the kit with CSS variables `--euclid-screen`,
  `--euclid-sheet`, `--euclid-row` (backgrounds) and `--euclid-accent`.
  ```tsx
  import { Navigator, useNavigator, Sheet, SwipeRow } from "@euclid/ui";
  // Screens: the root fills the screen; push() slides a screen in, with a back button and edge-swipe back.
  <div style={{ height: "100dvh" }}><Navigator title="Home"><Home /></Navigator></div>
  const nav = useNavigator(); nav.push(<Detail id={id} />, { title: "Detail" }); nav.pop();
  // Bottom sheet with stops (fractions of the screen); drag or flick down to close.
  <Sheet open={open} onClose={() => setOpen(false)} detents={[0.5, 0.9]} label="Edit">…</Sheet>
  // Swipe left for actions; a full swipe runs the first one.
  <SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: remove }]}>…row…</SwipeRow>
  // Controls (haptics included): use these instead of styled <select>/checkbox/number inputs.
  <Segmented value={v} onChange={setV} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }]} />
  <Toggle checked={on} onChange={setOn} label="Reminders" />
  <Stepper value={n} onChange={setN} min={0} max={10} label="Servings" />
  // Pull down to reload (resolve the promise when done).
  <PullToRefresh onRefresh={reload}>…list…</PullToRefresh>
  // Toasts: wrap the app in <ToastProvider>, then
  const toast = useToast(); toast("Deleted", { action: { label: "Undo", onAction: restore } });
  // Bottom tabs: <TabBar tabs={[{ id: "home", label: "Home", icon: <House /> }]} value={tab} onChange={setTab} />,
  // and pad content with TAB_BAR_SPACE.
  ```
  Theme extras: `--euclid-thumb` (segmented thumb), `--euclid-switch` (switch on color).
  With `Navigator`, set `body { padding-top: 0 }` (its bar handles the top safe area).
- The builder adds base styles (no tap flashes, text not selectable except in fields, no zoom on focus) and prints
  warnings for webby patterns. Fix the warnings. Add `select-text` to text people may want to copy (an address,
  a code).

## People and sharing
People never sign up inside an app: their Lineform account is the sign-in, and `euclid.user` is always there. Lineform
keeps who's in the app and who's connected with whom; you never build tables, invites or accounts for it.

**1. Pick what kind of app it is** with `"sharing"` in euclid.json:

| `"sharing"` | Who sees `shared` collections | Joining connects you with | For |
|---|---|---|---|
| `"together"` (default) | everyone in the app | everyone in it | a family list, a group's polls |
| `"community"` | everyone in the app | whoever shared it with you | an open, growing community |
| `"circles"` | you, and people you're connected with **in this app** | whoever shared it with you | a closed community: people connect inside the app to see each other's posts |
| `"spaces"` | everyone in the same space; each space has its own people and data | everyone in the space | many separate groups, like each household's grocery list |
| `"solo"` | just you (it can't be shared) | nobody | journals, trackers |

The code is the same in every mode: read and write with the SDK as usual, and Lineform decides what each person
sees. `private`, `collect` and `readonly` collections work the same everywhere. Fine-tune with an object instead:
`{ "groups": "one" | "spaces", "see": "everyone" | "connections", "connect": "everyone" | "sharer" | "none",
"invite": "everyone" | "admins", "choose": ["sharer", "joiner"] }`. With `choose`, Lineform asks instead of deciding:
the person sharing picks "everyone here" or "just me", and the person joining ticks who else to connect with.

**2. Let people add and connect inside the app.** `const people = useMembers()` (or `await euclid.members()`) gives
`[{ id, name, role, isYou, connection }]`, where `connection` is `"you"`, `"connected"`, `"requested"` (you asked),
`"incoming"` (they asked) or `"none"`, and `id` matches documents' `ownerId`. It refreshes by itself when people join,
leave or connect. Then pick how much of the screen you draw:
- **Lineform's screen, one call:** `euclid.people.open()` shows everyone in the app, requests to answer, Connect
  buttons and Add people. `euclid.people.invite()` opens just "Add people" (connections to add, or a link/code).
- **Lineform's screens in your words:** all of these take `{ title, message }`, and use your app's color:
  `euclid.people.open({ title: "Your club", message: "Connect to see each other's picks." })`. Also
  `euclid.people.connect(id, { title, message })` (asks after a confirmation) and
  `const [who] = await euclid.people.pick({ title: "Assign to" })` (choose someone; `[]` if cancelled;
  `include: "connections"` also offers the person's Lineform connections, who join when picked).
- **Your own screen, no Lineform UI:** draw the list from `useMembers()` and call `await euclid.people.request(id)`
  (→ `"requested"`, or `"connected"` if they'd asked you), `accept(id)`, `decline(id)` and `disconnect(id)` (in this app
  only). They act at once; Lineform shows a short notice like "Connected with Sam" so nothing happens unseen.
  `await euclid.people.requests()` gives `{ incoming, outgoing }` made in this app.

Any member can add people unless `"invite": "admins"`. In `shared` collections people change only their own
documents, so record replies or reactions as new documents rather than editing someone else's. To let people address
each other, store the other person's `id` in a document (e.g. `{ to: id, text }`).

**Spaces:** a personal space is made the first time someone opens the app, and the app only ever sees the current
space (data, members, live updates, `ctx.data`). `euclid.space` is `{ id, name }`; offer a switcher with
`await euclid.spaces.list()` (`[{ id, name, people, current }]`), `await euclid.spaces.create(name)` and
`await euclid.spaces.open(id)` (reloads the app there). `euclid.people.invite()` invites to the current space, or
shares the app so the other person gets a space of their own. See `examples/pantry`.

**On your server**, `ctx.data` sees every document whatever the mode, so a server that hands out circles data should
filter it with `await ctx.people.connections(ctx.user.id)` (who they're connected with in this app).

## Reminders (iPhone)
Daily notifications that repeat until something is done, with a button on the lock screen. The hub schedules them;
on the web `euclid.reminders.supported` is false and the calls do nothing.
```ts
await euclid.reminders.set({
  id: "dishes",                                          // a-z, 0-9 and -, unique within the app
  title: "Your turn: dishes",
  body: "Tap Done when they're put away",
  firstAt: "20:00",                                      // local time, every day
  repeatEveryMinutes: 30,                                // again until done
  maxPerDay: 4,
  doneWhen: { collection: "done", id: "dishes-{date}" }, // done once this document exists
  action: { label: "Done", set: { collection: "done", id: "dishes-{date}", data: { choreId: "dishes", date: "{date}" } } },
});
await euclid.reminders.markDone("dishes");               // after the app writes the document itself
await euclid.reminders.remove("dishes");
```
`{date}` is the local date of that day's reminder and `{now}` the time the button was tapped. Use ids you choose
(`set` with `dishes-{date}`) so the reminder can tell when it's done.

## Library card (optional, recommended)
The hub's library shows each app as a card: a small, non-interactive picture, like a widget. Without one it shows a
snapshot of the app's last screen. A card shows the one thing that matters right now, visually: whose turn it is
tonight, what's overdue, the latest message, stores on a map. You draw it, in `src/card.tsx`, with React and Tailwind (your
`src/index.css` theme applies):
```tsx
import { CardLayout, type CardProps, type Doc } from "@euclid/card";

export default function Card({ data, size, now, me }: CardProps<{ dishes: Doc<{ date: string }> | null }>) {
  return (
    <CardLayout className={data.dishes ? "bg-teal-600 text-white" : "bg-zinc-100"} footer={<span className="text-sm">Dishes · 8 pm</span>}>
      <div className="grid flex-1 place-items-center text-4xl font-bold">{data.dishes ? "Done" : "Not yet"}</div>
    </CardLayout>
  );
}
```
and declare the data it reads in euclid.json (at most 5 queries; `{date}` is today's local date, `{me}` the viewer;
`{ "members": true }` gives everyone's `{ id, name, isYou }`):
```jsonc
"card": { "data": { "dishes": { "collection": "done", "id": "dishes-{date}" }, "today": { "collection": "done", "where": { "date": "{date}" } } } }
```
- Sizes: `size` is `"wide"` (350×236, the app used last) or `"small"` (167×196). Fill the whole frame
  (`h-full`, your own background); the library rounds the corners. Design for both.
- **Use `CardLayout`.** The library cuts a rounded notch from the bottom-right corner and puts your app's icon in
  it (52×52 on wide cards, 42×42 on small). `CardLayout` gives you a main part on top (a flex column; your content
  goes in it) and a `footer` line in the strip beside the icon, centered on it: a caption, a time, a row of dots.
  Props: `className` (background, text color), `padding` (points, default 16), `footer`. The Card tab shows the
  notch.
- Full-bleed pictures (a map, a photo) can skip `CardLayout` and let the notch cut into the picture; keep anything
  important out of the corner with `var(--euclid-card-notch)` (e.g. `right-[var(--euclid-card-notch)]`).
- It's a picture: nothing can be tapped, no state, no effects. It gets its data passed in; it can't call the SDK or
  fetch. Images (photos, map tiles) only from hosts in `connects`.
- Imports: `react`, `@euclid/card` (types and `CardLayout`), `lucide-react`, `date-fns`, `clsx`, and your own plain modules.
- Handle no data (`null`, `[]`): show an inviting empty state, not a blank card.
- Preview it with the **Card** tab next to your app preview (test data or no data).

## Data: always use the SDK
Don't use localStorage, IndexedDB or fetch for app data. They aren't synced across devices, and on the web they
don't persist at all. `fetch` to other sites is blocked unless the host is declared in `connects` (above).
```ts
import { euclid } from "@euclid/sdk";
import { useEuclid, useQuery } from "@euclid/sdk/react";

await euclid.ready();                                    // or useEuclid() in components
euclid.user;                                             // { id, displayName, email }
euclid.app.role;                                         // 'owner' | 'admin' | 'member'

const note = await euclid.data.insert("notes", { text: "Buy dish soap" });  // → { id, ownerId, createdAt, updatedAt, ...fields }
await euclid.data.set("done", "dishes-2026-12-25", { choreId: "dishes", date: "2026-12-25" });  // create-or-replace with your own id
await euclid.data.update("notes", note.id, { done: true });     // shallow merge
await euclid.data.remove("notes", note.id);
const page = await euclid.data.query("done", {
  where: { choreId: "dishes", date: { gte: "2026-12-01" }, by: { in: ["dishwasher", "hand"] } },
  orderBy: "-createdAt",                                 // field or -field
  limit: 50,                                             // max 100; page.nextCursor for more
});

// In components: live. Re-runs whenever the collection changes, here or on anyone else's device.
const { data, loading, error } = useQuery<{ name: string; at: string }>("chores", { orderBy: "at" });

// Data read another way (through the app's server): refetch when collections change anywhere.
useLive(["chores", "done"], refresh);                    // from "@euclid/sdk/react"; or euclid.data.onChange(name, fn)
```
- Documents are JSON objects up to 64 KB. Field names `id`, `ownerId`, `createdAt`, `updatedAt` and anything
  starting with `_` are reserved.
- **Documents are schemaless and outlive deployments.** When you change a document's shape, older documents keep
  the old shape. Handle missing or old fields in code; don't assume every document matches the current type.
- Dates as keys: use the user's local date (`date-fns` `format(new Date(), "yyyy-MM-dd")`).

## Allowed imports
`react`, `react-dom`, `@euclid/sdk`, `@euclid/sdk/react`, `@euclid/ui`, `lucide-react`, `date-fns`, `clsx`, `recharts`, `zod`,
`zod/mini`. Anything else fails the build. Prefer `zod/mini` over `zod` (the full `z` namespace adds ~440 KB), and
call `z.config({ jitless: true })` if you use zod. `recharts` adds ~240 KB, so only use it for real charts.

## Look and feel
- **Screens fit the phone; the page never scrolls.** Like a native app, each screen is laid out to fit, and only the
  parts that are really long (a feed, a history) scroll, inside their own area. The page itself is fixed (the
  builder's base styles). Build screens with `<Screen>` (a full-height column) and put long lists in `<Scroll>`
  (takes the space that's left), both from `@euclid/ui`, or use `flex-1 min-h-0 overflow-y-auto` yourself. Make
  things fit: smaller type, tighter spacing, fewer items shown. If a screen still overflows, the page falls back to
  scrolling and the console warns; fix it.
- It runs full screen on a phone: design mobile-first, with large tap targets, and respect safe areas (the
  template's `index.css` pads `body` with `env(safe-area-inset-*)`).
- Tailwind v4: theme colors go in `@theme` in `src/index.css`.

## Deploying
`euclid deploy` builds locally and uploads a preview; `euclid deploy --promote` (or `euclid promote`) makes it live.
