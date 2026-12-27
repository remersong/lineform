// The words on the landing page's longer lists (Landing.tsx).
export const FEATURES: [string, string][] = [
  ["Accounts", "Everyone has one account that works in every app. Your app knows who's using it without a sign-up screen or passwords."],
  ["A database", "Each app has its own. You decide who can see each kind of item in the app: only the person who added it, everyone, or the people it was sent to. The app's owner can look up anything saved in it."],
  ["Live updates", "When someone changes something, everyone else's screen updates by itself."],
  ["Sharing", "Invite people by link or email. An app can be shared by everyone in it, split into separate groups, or work between people who connect."],
  ["Versions", "Every save is kept. A new version is a draft with test data until you make it live, and you can go back to an old one at any time."],
  ["Reminders", "Coming with the iPhone app: daily reminders, with a Done button on the lock screen."],
  ["Server code", "Some things shouldn't happen on people's phones, like counting secret votes. That code runs on our servers. It can also run on a schedule, or when another service calls it."],
  ["Keys kept private", "If your app uses another service, such as maps, we store its key and add it to each request. It never reaches anyone's phone."],
  ["Errors", "When the app breaks for someone, you see the error, the version, and how many people it affected."],
  ["A native feel", "Sheets, swipes and switches move the way iPhone controls do. The iPhone app, coming soon, adds full screen, haptics and system dialogs."],
];

export const OWNED: [string, string][] = [
  ["The code", "Download any version as a folder of ordinary React and TypeScript files."],
  ["The data", "Download everything the app has saved as one JSON file, whenever you want."],
  ["The AI", "The app isn't tied to the AI that wrote it. Start with a free one and continue with another."],
  ["The decisions", "Who gets in, what changes and when. Nothing goes live until you say so."],
];

export const FILES: [string, string, string][] = [
  ["lineform.json", "What the app stores and who can see it. The API checks these rules on every read and write.", `{
  "name": "Turns",
  "icon": "repeat",
  "color": "#2563eb",
  "sharing": "groups",
  "collections": {
    "chores": { "access": "shared", "edit": "anyone" },
    "done":   { "access": "shared" },
    "notes":  { "access": "private" }
  }
}`],
  ["src/data.ts", "Read and write from React. useQuery re-renders when anyone changes the collection.", `import { lineform } from "@lineform/sdk";
import { useQuery } from "@lineform/sdk/react";

type Chore = { name: string; at: string };

export const useChores = () =>
  useQuery<Chore>("chores", { orderBy: "at" });

export const addChore = (chore: Chore) =>
  lineform.data.insert("chores", chore);

export const moveChore = (id: string, at: string) =>
  lineform.data.update("chores", id, { at });`],
  ["server/index.ts", "Optional. Runs in its own isolate. The caller's identity is already verified.", `import { route, type Server } from "@lineform/server";

export default {
  requests: route({
    "POST /chores/:id/done": async (request, ctx) => {
      if (!ctx.user) return new Response(null, { status: 401 });

      const { date } = await request.json();
      const choreId = ctx.params.id!;
      const done = await ctx.data.set(
        "done",
        \`\${choreId}-\${date}\`,      // once per chore per day
        { choreId, date },
        { as: ctx.user.id },
      );
      return Response.json(done);
    },
  }),
} satisfies Server;`],
  ["Terminal", "One file to download, which needs only Node. Work in any editor; builds run on your machine.", `node lineform.mjs new "Turns"           # a folder with a working app
cd Turns

node lineform.mjs preview               # local preview with test data
node lineform.mjs check                 # build errors and likely mistakes
node lineform.mjs look                  # a picture of it at phone size
node lineform.mjs save "Add reminders"  # upload a draft
node lineform.mjs live                  # make it live`],
];

export const SPECS: [string, string][] = [
  ["App", "React, TypeScript and Tailwind, bundled with esbuild. It comes with our UI kit, zod, date-fns, recharts, clsx and lucide-react, and you can import other npm packages."],
  ["Data", "JSON documents in collections, stored in SQLite on Cloudflare D1. Filter, sort and page through queries. Test data and real data are separate."],
  ["Access", "Declared per collection: private, shared, sent, collect or readonly. Requests use 15-minute tokens limited to one app, one person and one role."],
  ["Live updates", "A WebSocket sends the name of the collection that changed, never the data. Each device then refetches under its own access rules."],
  ["Server", "Request handlers in a separate isolate for each app, on Cloudflare Workers. It can reach the app's own data and the hosts the app declares."],
  ["Network", "A content security policy blocks every host that isn't listed in lineform.json. People can see the list. API keys stay on the server."],
  ["Isolation", "In the iPhone app, each app has its own origin in WebKit. On the web it runs in a sandboxed iframe. Apps never get a person's session."],
  ["Versions", "Immutable. Going back means pointing the app at an earlier build, so it's immediate."],
  ["Tools", "A command line tool, a browser editor with live preview, and an MCP server. Projects include AGENTS.md and CLAUDE.md, so coding agents know the rules."],
];

export const LIMITS: [string, string][] = [["Documents", "10,000 per app"], ["Document size", "64 KB"], ["App source", "2 MB"], ["Built app", "10 MB"], ["Server time", "About 50 ms of CPU per request"]];

export const NOT_FOR = ["Public websites. People sign in to use an app here.", "Large datasets, or work that needs SQL joins.", "Native Swift or Kotlin code, widgets, or your own App Store listing.", "npm packages that need Node, WebAssembly or web workers."];

export const ROLES: [string, string][] = [["Owner", "Everything, including deleting the app"], ["Admin", "Change the app, make versions live, manage people"], ["Member", "Use the app and ask for changes"]];
