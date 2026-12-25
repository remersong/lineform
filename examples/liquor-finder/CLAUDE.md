# Building a Euclid app

This is a Euclid app: a small React + TypeScript + Tailwind web app that runs inside the Euclid hub (iPhone) and
web shell. Euclid provides data storage, sign-in and hosting, so there is no server code here.

## Keep `import "@euclid/sdk"` in src/main.tsx
It connects the app to the Euclid shell. Without it, the shell assumes the app failed to start.

## Files that matter
Only these are deployed: `euclid.json`, `index.html`, and `src/**/*.{tsx,ts,jsx,js,css,json}`. The entry point is
`src/main.tsx`. Other files (package.json, tsconfig.json, this file) stay local.

## euclid.json
```jsonc
{
  "name": "My App",          // ≤ 40 chars
  "icon": "sparkles",        // lucide icon name or one emoji
  "color": "#2563eb",
  "collections": {            // every collection the app reads or writes must be declared
    "items": { "access": "private" }
  }
}
```
Collection names: lowercase letters, digits and `_`, starting with a letter. Access modes:
- `private`: each user sees only their own documents.
- `shared`: all members read everything; members change their own; admins change anything.
- `collect`: members create and see their own; admins see and change everything (forms, submissions).
- `readonly`: everyone reads; only admins write.

## Data: always use the SDK
Don't use localStorage, IndexedDB or fetch for app data. They aren't synced across devices, and on the web they
don't persist at all. `fetch` to other sites is blocked unless the host is declared in `connects` (above).
```ts
import { euclid } from "@euclid/sdk";
import { useEuclid, useQuery } from "@euclid/sdk/react";

await euclid.ready();                                    // or useEuclid() in components
euclid.user;                                             // { id, displayName, email }
euclid.app.role;                                         // 'owner' | 'admin' | 'member'

const doc = await euclid.data.insert("items", { text: "hi" });   // → { id, ownerId, createdAt, updatedAt, ...fields }
await euclid.data.set("doses", "2026-12-24", { takenAt });       // create-or-replace with your own id
await euclid.data.update("items", doc.id, { done: true });       // shallow merge
await euclid.data.remove("items", doc.id);
const page = await euclid.data.query("items", {
  where: { done: false, count: { gte: 2 }, tag: { in: ["a", "b"] } },
  orderBy: "-createdAt",                                 // field or -field
  limit: 50,                                             // max 100; page.nextCursor for more
});

// In components: re-runs automatically after this app writes to the collection.
const { data, loading, error } = useQuery<{ text: string }>("items", { orderBy: "-createdAt" });
```
- Documents are JSON objects up to 64 KB. Field names `id`, `ownerId`, `createdAt`, `updatedAt` and anything
  starting with `_` are reserved.
- **Documents are schemaless and outlive deployments.** When you change a document's shape, older documents keep
  the old shape. Handle missing or old fields in code; don't assume every document matches the current type.
- Dates as keys: use the user's local date (`date-fns` `format(new Date(), "yyyy-MM-dd")`).

## Allowed imports
`react`, `react-dom`, `@euclid/sdk`, `@euclid/sdk/react`, `lucide-react`, `date-fns`, `clsx`, `recharts`, `zod`,
`zod/mini`. Anything else fails the build. Prefer `zod/mini` over `zod` (the full `z` namespace adds ~440 KB), and
call `z.config({ jitless: true })` if you use zod. `recharts` adds ~240 KB, so only use it for real charts.

## Look and feel
- It runs full screen on a phone: design mobile-first, with large tap targets, and respect safe areas (the
  template's `index.css` pads `body` with `env(safe-area-inset-*)`).
- Tailwind v4: theme colors go in `@theme` in `src/index.css`.

## Deploying
`euclid deploy` builds locally and uploads a preview; `euclid deploy --promote` (or `euclid promote`) makes it live.
