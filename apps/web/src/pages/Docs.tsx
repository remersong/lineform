// Docs: how to make Lineform apps, for people (Claude reads the same rules from the template's CLAUDE.md). Guides as pages
// with their own list on the left; the UI kit page runs every component live in a phone-sized frame.
import { NAME } from "../brand";
import { previewDocument } from "@lineform/shell-kit";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { buildInWorker } from "../build/client";
import { KIT_DEMO_FILES } from "../docs/kit-demo";
import { A, C, Code, Figure, H, List, P, Table } from "../docs/parts";
import { Ai } from "../docs/ai";
import { Guests } from "../docs/guests";
import { People } from "../docs/people";
import { Link, navigate } from "../router";
import { claudePluginCommand } from "../start/messages";
import { useWorkspace, Workspace } from "../shell";

const PAGES = [
  { group: "Basics", id: "start", title: "Getting started", body: Start },
  { group: "Basics", id: "ai", title: "Using an AI", body: () => <Ai origin={location.origin} /> },
  { group: "Basics", id: "files", title: "An app's files", body: Files },
  { group: "Basics", id: "versions", title: "Versions and testing", body: Versions },
  { group: "Concepts", id: "accounts", title: "Accounts and people", body: Accounts },
  { group: "Concepts", id: "data", title: "The database", body: Data },
  { group: "Concepts", id: "access", title: "Who sees what", body: Access },
  { group: "Concepts", id: "cards", title: "Library cards", body: Cards },
  { group: "Concepts", id: "live", title: "Live updates", body: Live },
  { group: "Concepts", id: "backend", title: "Backend", body: Backend },
  { group: "Features", id: "sharing", title: "Sharing and people", body: People },
  { group: "Features", id: "guests", title: "Guests", body: Guests },
  { group: "Features", id: "outside", title: "Other sites and services", body: Outside },
  { group: "Features", id: "native", title: "Native features", body: Native },
  { group: "Features", id: "reminders", title: "Reminders", body: Reminders },
  { group: "Features", id: "kit", title: "UI kit", body: Kit },
  { group: "Reference", id: "limits", title: "Limits", body: Limits },
  { group: "Reference", id: "help", title: "When something's wrong", body: Help },
] as const;

export function Docs({ page }: { page?: string }) {
  const current = PAGES.find((p) => p.id === page) ?? PAGES[0];
  const index = PAGES.indexOf(current);
  const next = PAGES[index + 1];
  // Braces matter: scrollTo returns a Promise in newer browsers, and an effect must return nothing or a cleanup.
  useEffect(() => {
    document.querySelector("main")?.scrollTo(0, 0);
  }, [current.id]);
  // Before signing in there's no workspace: Site.tsx puts its own frame around this.
  const Frame = useWorkspace() ? Workspace : Fragment;
  return (
    <Frame>
      <div className="mx-auto flex max-w-[1180px] gap-10 px-5 py-7 sm:px-9">
        <nav className="sticky top-7 hidden w-[190px] shrink-0 self-start lg:block">
          {PAGES.map((p, i) => (
            <div key={p.id}>
              {p.group !== PAGES[i - 1]?.group && <p className={`px-2.5 pb-1.5 text-[12px] font-semibold text-muted ${i ? "pt-5" : ""}`}>{p.group}</p>}
              <Link to={`/docs/${p.id}`} className={`block rounded-[9px] px-2.5 py-1.5 text-[14px] transition ${p.id === current.id ? "bg-tile font-semibold ring-1 ring-line" : "text-ink/75 hover:text-ink"}`}>
                {p.title}
              </Link>
            </div>
          ))}
        </nav>
        <article className="min-w-0 flex-1">
          <select value={current.id} onChange={(e) => navigate(`/docs/${e.target.value}`)} aria-label="Page" className="mb-5 h-10 w-full rounded-[12px] bg-tile px-3 font-semibold ring-1 ring-line lg:hidden">
            {PAGES.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
          <h1 className="text-[34px] leading-tight font-extrabold tracking-[-0.03em]">{current.title}</h1>
          <div className="docs mt-5 max-w-[720px] text-[15.5px] leading-[1.65]">
            <current.body />
          </div>
          {next && (
            <Link to={`/docs/${next.id}`} className="mt-12 flex max-w-[720px] items-center justify-between rounded-[18px] bg-tile px-5 py-4 ring-1 ring-line transition hover:ring-brand">
              <span className="text-[13px] text-muted">Next</span>
              <span className="font-semibold">{next.title} →</span>
            </Link>
          )}
        </article>
      </div>
    </Frame>
  );
}

function Start() {
  const uploadApp = useWorkspace()?.uploadApp;
  return (
    <>
      <P>A {NAME} app is a small React app, with an optional backend. {NAME} runs both, signs people in, stores the data and keeps it in sync, so there's nothing to host.</P>
      <P>The examples on these pages build one app, <b>Turns</b>: a household's chores and whose turn it is. Chores are shared, the app reminds you when it's your turn, the card shows tonight's chores, and when someone taps Done it disappears from everyone's list.</P>
      <H>Make one with an AI</H>
      <P><A to="/start">Make an app</A> has the steps for each of these, and shows when each one worked.</P>
      <Table
        head={["With", "How it works"]}
        rows={[
          [<b>Codex</b>, <>Add {NAME} as an MCP server at <C>{`${location.origin}/mcp`}</C>, in its settings. Codex writes the files, and the app's page builds them in your browser. It can also work the way Claude Code does.</>],
          [<b>Claude Code</b>, <>Give it one message. It reads <C>/start.md</C>, downloads a helper (<C>lineform.mjs</C>, one file, needs Node), and makes the app in a folder on your computer. In a terminal, our plugin does it with less asking: <C>{claudePluginCommand}</C>, then <C>/lineform:app</C>.</>],
          [<b>Claude chat</b>, <>Add {NAME} as a connector (MCP) at <C>{`${location.origin}/mcp`}</C>. Claude writes the files, and the app's page builds them in your browser.</>],
          [<b>Any chatbot</b>, "Copy a message into it, and paste the answer back."],
        ]}
      />
      <H>The helper's commands</H>
      <P>Run them in the app's folder. They're for your AI, and work the same if you type them.</P>
      <Code lang="terminal">{`node lineform.mjs login               # sign in, in the browser
node lineform.mjs new "Turns"         # make an app, with its files here
node lineform.mjs open turns          # get an app you already have
node lineform.mjs check               # build it, list errors and warnings
node lineform.mjs preview             # see it with test data as you edit
node lineform.mjs save "Add chores"   # save a draft
node lineform.mjs live                # make the newest draft live`}</Code>
      <P>A new folder has the guide AI tools read, as <C>AGENTS.md</C> and <C>CLAUDE.md</C> (the same text), and three small complete apps in <C>EXAMPLES.md</C>. If you write the app yourself, they're the quickest way to see how things are done.</P>
      <P>Or {uploadApp ? <button onClick={uploadApp} className="font-semibold text-brand hover:underline">upload a folder or zip</button> : "sign in and upload a folder or zip"}, starting from the template there.</P>
      <H>Change one in the browser</H>
      <P>Open an app's page from <A to="/apps">Apps</A> and choose <b>Edit code</b>. The editor shows a live preview as you type and saves a draft when you're ready.</P>
      <H>On iPhone</H>
      <P>Apps open in any browser, phones included. The {NAME} app for iPhone is coming soon, and these pages say where something needs it.</P>
    </>
  );
}

function Files() {
  return (
    <>
      <Code lang="layout">{`lineform.json      name, icon, color, collections, what it connects to
index.html
src/main.tsx     starts the app (keep import "@lineform/sdk")
src/data.ts      the app's data layer: types, hooks to read, functions to write
src/App.tsx      the screens
src/card.tsx     the library card (optional)
server/index.ts  the app's backend (optional)`}</Code>
      <P>Only <C>lineform.json</C>, <C>index.html</C>, <C>src/</C> and <C>server/</C> are uploaded. Styling is Tailwind.</P>
      <H>npm packages</H>
      <P>React, <C>@lineform/sdk</C>, <C>@lineform/ui</C>, <C>lucide-react</C>, <C>date-fns</C>, <C>clsx</C>, <C>recharts</C> and <C>zod</C> come with {NAME}. For anything else on npm, import it by name. There's nothing to install: the build gets it, and keeps the exact versions in <C>lineform.lock.json</C> so later builds are the same.</P>
      <Code lang="lineform.json">{`"packages": { "three": "0.180.0" }`}</Code>
      <P>Add <C>"packages"</C> only to pick a version. Without it you get the newest. Packages made for Node don't work, and neither does <C>eval</C>. WebAssembly, web workers, audio and video do. For the address of a package's file, like its <C>.wasm</C>, add <C>?url</C> to the import. The build says when a package can't be used. The library card and <C>server/</C> can't use npm packages.</P>
      <H>lineform.json</H>
      <Code lang="lineform.json">{`{
  "name": "Turns",
  "icon": "repeat",
  "color": "#0d9488",
  "collections": {
    "chores": { "access": "shared" },
    "done": { "access": "shared" },
    "notes": { "access": "private" }
  }
}`}</Code>
      <P><C>icon</C> is a Lucide icon name. Design a fancier icon in the {NAME} app on iPhone: tap the app's icon in the library.</P>
      <H>Screens fit the phone</H>
      <P>Apps don't scroll as a page. Build each screen with <C>Screen</C>, and put only the long part (a feed, a history) in a <C>Scroll</C>. See the <Link to="/docs/kit" className="font-semibold text-brand">UI kit</Link>.</P>
    </>
  );
}

function Versions() {
  return (
    <>
      <P>Every save is a new version, numbered 1, 2, 3. Versions never change once saved, so you can always go back.</P>
      <H>Drafts</H>
      <P>A new version starts as a draft. Nobody sees it until you make it live. Open it to try it first: drafts use <b>test data</b>, kept apart from the real data, so trying a version can't break anything people rely on. The app page shows each version, where it was saved from and its note.</P>
      <H>Making it live</H>
      <P>On the app page, <b>Use this version</b> makes a draft live for everyone. If it breaks, <b>Go back to the previous version</b> puts the old one back in one tap; the broken version stays in the list.</P>
      <H>Test data</H>
      <P>The app page has a data viewer: look at real data (read only) or test data, which you can edit or reset. Your app's server runs against test data while you try a draft, too.</P>
      <H>Problems</H>
      <P>Errors people hit are recorded with the version and how many people it affected, and shown on the app page and in Activity on <A to="/">Home</A>. Your AI can read them too, to fix them.</P>
      <H>Requests</H>
      <P>Anyone in an app can ask for a change on <A to="/requests">Requests</A>. The people who make the app see them there and mark them done.</P>
    </>
  );
}

function Data() {
  return (
    <>
      <P>Every app gets its own database, ready to use: nothing to set up, host or connect. It holds <b>collections</b> (like folders) of <b>documents</b> (small JSON objects). You list the collections in <C>lineform.json</C>; {NAME} stores them, keeps them in sync on every device and enforces <A to="/docs/access">who sees what</A>.</P>
      <Figure caption="Turns' database: three collections, each full of documents">
        <div className="mx-auto grid max-w-[560px] gap-3 sm:grid-cols-3">
          {[
            { name: "chores", note: "shared", docs: ["Dishes · 20:00", "Trash · 21:00", "Plants · 09:00"] },
            { name: "done", note: "shared", docs: ["dishes-2026-12-25", "trash-2026-12-24"] },
            { name: "notes", note: "private", docs: ["Buy dish soap"] },
          ].map((c) => (
            <div key={c.name} className="rounded-2xl bg-tile p-3 ring-1 ring-line">
              <p className="font-mono text-[13px] font-bold">{c.name}</p>
              <p className="text-[11.5px] text-muted">{c.note}</p>
              <div className="mt-2 space-y-1.5">
                {c.docs.map((d) => (
                  <p key={d} className="truncate rounded-lg bg-surface px-2 py-1.5 font-mono text-[11.5px]">{d}</p>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Figure>
      <H>A document</H>
      <P>Whatever fields you save, plus four {NAME} adds:</P>
      <div className="my-4 overflow-x-auto rounded-[16px] bg-[#16161a] px-5 py-4 font-mono text-[13px] leading-[1.75] text-[#e8e8ec]">
        <p>{"{"}</p>
        <p className="pl-4">"name": "Dishes",</p>
        <p className="pl-4">"at": "20:00",</p>
        {[
          ["id", '"dishes"', "yours, or made up for you"],
          ["ownerId", '"8f4c…"', "who wrote it"],
          ["createdAt", '"2026-12-25T18:02:11Z"', ""],
          ["updatedAt", '"2026-12-25T19:40:03Z"', ""],
        ].map(([k, v, note], i, all) => (
          <p key={k} className="pl-4">
            <span className="text-amber-300">"{k}"</span>: {v}
            {i < all.length - 1 ? "," : ""}
            {note && <span className="text-white/40">{"  "}// {note}</span>}
          </p>
        ))}
        <p>{"}"}</p>
      </div>
      <H>Reading and writing</H>
      <Code lang="src/data.ts">{`// Read: re-renders by itself when anyone changes the collection
const { data: chores } = useQuery<Chore>("chores", { orderBy: "at" });

// Write
await lineform.data.insert("notes", { text: "Buy dish soap" });      // a new document
await lineform.data.set("chores", "dishes", { name: "Dishes", at: "20:00" }); // own id
await lineform.data.update("chores", "dishes", { at: "20:30" });     // change some fields
await lineform.data.remove("chores", "dishes");`}</Code>
      <P>Keep these in <C>src/data.ts</C>, like the template, so screens just call them.</P>
      <H>Finding things</H>
      <Code lang="ts">{`const page = await lineform.data.query("done", {
  where: { choreId: "dishes", date: { gte: "2026-12-01" } },
  orderBy: "-date",
  limit: 50,
});`}</Code>
      <P>A plain value means equal; or use <C>ne</C>, <C>gt</C>, <C>gte</C>, <C>lt</C>, <C>lte</C>, <C>in</C>. Sort with <C>-</C> for newest first. Up to 100 at a time, with <C>page.nextCursor</C> for more.</P>
      <H>When people act at once</H>
      <P>Two people changing different fields of one document both keep their change. For the rest there are two tools:</P>
      <Code lang="ts">{`// Add to a number on an item that exists. Every one counts, however many come at once.
await lineform.data.increment("chores", "dishes", { timesDone: 1 });

// Change it only if nobody has since you read it, like taking a chore nobody has yet.
try {
  await lineform.data.update("chores", chore.id, { takenBy: lineform.user.id }, { ifUnchanged: chore.updatedAt });
} catch (e) {
  if ((e as LineformError).code === "changed") show("Someone got there first");
}`}</Code>
      <P><C>set</C> also takes <C>{"{ ifMissing: true }"}</C>, which saves only if nothing has that id yet. Otherwise the error's code is <C>exists</C>.</P>
      <H>Real data and test data</H>
      <Figure caption="Trying a draft never touches what people rely on">
        <div className="mx-auto grid max-w-[520px] grid-cols-2 gap-3 text-center">
          <div className="rounded-2xl bg-tile p-4 ring-1 ring-line">
            <p className="text-[13px] font-bold">The live version</p>
            <p className="mt-1 text-[12px] text-muted">everyone uses it</p>
            <p className="mt-3 rounded-lg bg-emerald-500/15 py-1.5 text-[12.5px] font-semibold text-emerald-600 dark:text-emerald-400">real data</p>
          </div>
          <div className="rounded-2xl bg-tile p-4 ring-1 ring-line">
            <p className="text-[13px] font-bold">A draft</p>
            <p className="mt-1 text-[12px] text-muted">you're trying it</p>
            <p className="mt-3 rounded-lg bg-amber-500/15 py-1.5 text-[12.5px] font-semibold text-amber-600 dark:text-amber-400">test data</p>
          </div>
        </div>
      </Figure>
      <List
        items={[
          <>Documents are up to 64 KB, and keep their shape when your code changes: old ones keep old fields, so handle missing ones.</>,
          <>A collection that isn't in <C>lineform.json</C> fails with <C>unknown_collection</C>.</>,
          <>Don't keep app data in <C>localStorage</C>: it doesn't sync, and on the web it isn't kept.</>,
        ]}
      />
    </>
  );
}

function Access() {
  type Mode = "private" | "shared" | "collect" | "readonly";
  const [mode, setMode] = useState<Mode>("shared");
  const ABOUT: Record<Mode, string> = {
    private: "Each person's own: nobody else sees it, not even the app's owner. The app's server doesn't either, unless you ask for it with serverReads.",
    shared: "Everyone in the app sees everything; people change their own.",
    collect: "People add their own; only owners and admins see all of it. Forms and sign-ups.",
    readonly: "Owners and admins write it; everyone reads. A menu, a price list.",
  };
  const EXAMPLE: Record<Mode, string> = { private: "notes", shared: "chores", collect: "signups", readonly: "menu" };
  // The same rules the server enforces on every request (apps/api/src/data.ts).
  const rows: { who: string; see: boolean; change: boolean; add: boolean }[] = [
    { who: "Sam, who wrote it", see: true, change: mode !== "readonly", add: mode !== "readonly" },
    { who: "Alex, also in the app", see: mode === "shared" || mode === "readonly", change: false, add: mode !== "readonly" },
    { who: "The app's owner or an admin", see: mode !== "private", change: mode !== "private", add: true },
  ];
  const Mark = ({ ok }: { ok: boolean }) => (
    <span className={`inline-grid size-6 place-items-center rounded-full text-[13px] font-bold ${ok ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-ink/[0.06] text-muted"}`}>{ok ? "✓" : "–"}</span>
  );
  return (
    <>
      <P>Each collection has one <C>access</C> setting in <C>lineform.json</C>, and {NAME} enforces it on every read and write. Pick one to see what it means for a document Sam wrote:</P>
      <div className="my-5 rounded-[20px] bg-tile p-4 ring-1 ring-line">
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-surface p-1">
          {(["private", "shared", "collect", "readonly"] as Mode[]).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`flex-1 rounded-lg px-3 py-2 font-mono text-[13px] font-semibold transition ${m === mode ? "bg-tile shadow-sm ring-1 ring-line" : "text-muted hover:text-ink"}`}>
              {m}
            </button>
          ))}
        </div>
        <p className="mt-3 px-1 text-[14.5px]">{ABOUT[mode]}</p>
        <table className="mt-3 w-full text-left text-[14px]">
          <thead>
            <tr className="text-muted">
              <th className="py-2 font-semibold"></th>
              <th className="py-2 text-center font-semibold">See it</th>
              <th className="py-2 text-center font-semibold">Change it</th>
              <th className="py-2 text-center font-semibold">Add new ones</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.who} className="border-t border-line">
                <td className="py-2.5 pr-2">{r.who}</td>
                <td className="text-center"><Mark ok={r.see} /></td>
                <td className="text-center"><Mark ok={r.change} /></td>
                <td className="text-center"><Mark ok={r.add} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 rounded-xl bg-[#16161a] px-4 py-3 font-mono text-[12.5px] text-[#e8e8ec]">
          "collections": {"{"} "{EXAMPLE[mode]}": {"{"} "access": "<span className="text-amber-300">{mode}</span>" {"}"} {"}"}
        </div>
      </div>
      <P>There's more for apps where people have groups or friends: messages to certain people, comments, and items anyone can edit. See <A to="/docs/sharing">Sharing and people</A>.</P>
      <List
        items={[
          <>In <C>readonly</C>, members can't write at all, so documents there come from owners and admins.</>,
          <>An app's <A to="/docs/backend">server</A> acts as the app. It sees everything people share, but other people's private things only if you add <C>{'"serverReads": true'}</C> to the collection, which people are told before they join.</>,
          <>Need finer rules ("only the person it's assigned to can tick it")? Write through the app's server, which checks before saving.</>,
        ]}
      />
    </>
  );
}

function Live() {
  return (
    <>
      <P>When anyone changes data, every device with the app open updates within a moment, without refreshing. You don't have to do anything for data read with <C>useQuery</C>.</P>
      <H>Data read another way</H>
      <P>If your app reads through its server (or keeps its own copy), refetch when collections change anywhere:</P>
      <Code lang="tsx">{`import { useLive } from "@lineform/sdk/react";

useLive(["chores", "done"], refresh);   // refresh when either collection changes`}</Code>
      <P>Outside React: <C>{"const off = lineform.data.onChange(\"done\", refresh)"}</C>, and call <C>off()</C> to stop.</P>
      <H>How it works</H>
      <List
        items={[
          <>While an app is open it keeps one connection to {NAME}. Every write, from the app, someone else's phone, the web or the app's server, sends a note saying which collection changed.</>,
          <>The note never includes the data. Each device refetches under the normal access rules, so live updates can't show anyone a private document.</>,
          <>When the app goes to the background the connection closes; when it comes back it reconnects and refetches, so nothing is missed.</>,
          <>Changes that arrive together (a server writing several documents) cause one refetch, not many.</>,
        ]}
      />
    </>
  );
}

function Backend() {
  return (
    <>
      <P>Put code that should run on a server in <C>server/index.ts</C>: totals or rules across everyone's data, checks before saving, work with keys. {NAME} runs it in its own sandbox, never on people's phones. Turns uses one to keep score fairly and to record each chore once a day.</P>
      <Code lang="server/index.ts">{`import { route, type Server } from "@lineform/server";

export default {
  requests: route({
    // Who has done how many chores this month, so the app can say whose turn is fair
    "GET /tally": async (request, ctx) => {
      const tally = await ctx.data.aggregate("done", {
        where: { date: { gte: "2026-12-01" } },
        groupBy: "ownerId",
      });
      return Response.json(tally);
    },
    // Mark a chore done for today: once, by the person who did it
    "POST /chores/:id/done": async (request, ctx) => {
      if (!ctx.user) return new Response("Sign in", { status: 401 });
      const chore = await ctx.data.get("chores", ctx.params.id!);
      if (!chore) return Response.json({ message: "Gone" }, { status: 404 });
      const { date } = await request.json();
      const done = await ctx.data.set(
        "done",
        \`\${chore.id}-\${date}\`,
        { choreId: chore.id, date },
        { as: ctx.user.id },   // it's theirs: they did it
      );
      return Response.json(done);
    },
  }),
} satisfies Server;`}</Code>
      <P>Call it from the app:</P>
      <Code lang="ts">{`const res = await lineform.server.fetch("/tally");
const tally = await res.json();   // [{ by: { ownerId: "<person id>" }, count: 9 }, …]`}</Code>
      <H>What the server gets</H>
      <Table
        head={["", "What it is"]}
        rows={[
          [<C>ctx.user</C>, `who called: id, name and role, checked by ${NAME}`],
          [<C>ctx.data</C>, "get, query, count, aggregate, insert, set, update, increment, remove, batch: every document in the app, whatever the access mode. ctx.data.as(id) reads only what that person may see"],
          [<C>ctx.params</C>, <>the <C>:name</C> parts of the path</>],
          [<C>fetch</C>, <>sites listed in <C>connects</C>, and <C>services</C> with their keys</>],
        ]}
      />
      <H>Sending data both ways</H>
      <Code lang="src/data.ts">{`export async function markDone(choreId: string) {
  const res = await lineform.server.fetch(\`/chores/\${choreId}/done\`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date: today() }),
  });
  if (!res.ok) throw new Error((await res.json()).message ?? "Couldn't mark it done");
  return res.json();
}`}</Code>
      <P>Return errors as JSON with a status, like <C>{"Response.json({ message: \"Pick one\" }, { status: 400 })"}</C>, and show the message in the app. Paths can have parameters: <C>"POST /chores/:id/done"</C> puts the id in <C>ctx.params.id</C>.</P>
      <H>Patterns</H>
      <List
        items={[
          <><b>Once each:</b> save with an id made from what it's about, like <C>{"`${chore.id}-${date}`"}</C> for once a day, or <C>{"`${pollId}_${ctx.user.id}`"}</C> for once per person. Saving again replaces it.</>,
          <><b>Private data, shared totals:</b> keep entries in a <C>private</C> collection; the server counts them all and returns only the totals. Ballot keeps votes secret this way.</>,
          <><b>Rules before saving:</b> check the input and the caller, then write with <C>{"{ as: ctx.user.id }"}</C>. Add <C>"write": "server"</C> to the collection, so the app can't write there any other way. That goes for owners and admins too.</>,
          <><b>Cleaning up:</b> when something is deleted, the server can delete what belongs to it, even other people's private documents.</>,
        ]}
      />
      <H>Totals</H>
      <P><C>ctx.data.aggregate</C> counts and adds up every matching document, however many there are. It returns a row for each group, biggest first, or one row without <C>groupBy</C>.</P>
      <Code lang="ts">{`await ctx.data.aggregate("done", { groupBy: "choreId", sum: "minutes" });
// [{ by: { choreId: "dishes" }, count: 24, sum: { minutes: 360 } }, …]`}</Code>
      <P>There's also <C>avg</C>, <C>min</C> and <C>max</C>. Each takes a field or a list of them.</P>
      <H>Several writes at once</H>
      <P>With <C>ctx.data.batch</C>, all the writes are saved or none are. Marking a chore done and counting it can't end up half finished:</P>
      <Code lang="ts">{`await ctx.data.batch([
  { set: "done", id: \`\${chore.id}-\${date}\`, data: { choreId: chore.id, date }, as: ctx.user.id, ifMissing: true },
  { increment: "chores", id: chore.id, by: { timesDone: 1 } },
]);`}</Code>
      <P>If that chore was already done today, <C>ifMissing</C> stops the whole batch, so it isn't counted twice. The app gets a <C>409</C>. To handle it in the server, catch <C>Conflict</C> from <C>@lineform/server</C>.</P>
      <H>Seeing what it does</H>
      <P>Anything the server prints with <C>console.log</C> shows in the preview's console, and in the Log on the app page under Server. Errors show there too, with the line they came from. The newest 500 calls that printed something, failed, or came from a webhook or a job are kept.</P>
      <H>Webhooks</H>
      <P>Another service can tell your app that something happened. Say a dishwasher that can send a message when it's done:</P>
      <Code lang="server/index.ts">{`export default {
  hooks: route({
    "POST /dishwasher": async (request, ctx) => {
      if (request.headers.get("x-key") !== (await ctx.secret("dishwasher_key"))) {
        return new Response("No", { status: 401 });
      }
      await ctx.data.set("done", \`dishes-\${today()}\`, { choreId: "dishes", date: today() });
      return new Response("ok");
    },
  }),
} satisfies Server;`}</Code>
      <P>The app page shows the address to give the other service, under Server. It always reaches the live version. Anyone who knows the address can call it and <C>ctx.user</C> is null, so check the sender first, as above, or with the signature the service sends.</P>
      <H>Secrets</H>
      <P>List the names in <C>lineform.json</C>, like <C>{'"secrets": ["dishwasher_key"]'}</C>, and set the values on the app page. Only the server can read them, with <C>ctx.secret(name)</C>. If you're calling an API that needs a key, <C>services</C> is simpler: {NAME} adds the key for you.</P>
      <H>Scheduled jobs</H>
      <P>Give the job a time in <C>lineform.json</C> and write it under the same name in the server.</P>
      <Code lang="lineform.json">{`"schedules": {
  "weekly-tally": { "cron": "0 9 * * 1", "timezone": "America/New_York" }
}`}</Code>
      <Code lang="server/index.ts">{`export default {
  schedules: {
    "weekly-tally": async (ctx) => {
      const done = await ctx.data.count("done");
      await ctx.data.insert("weeks", { done });
    },
  },
} satisfies Server;`}</Code>
      <P>The five parts are minute, hour, day of the month, month and day of the week, so this is Mondays at 9:00. Without a time zone it's UTC. Jobs start when their version is live, run every 5 minutes at most, and an app can have 10. To try one first, use <b>Try with test data</b> on the app page.</P>
      <P>In an app with groups, webhooks and jobs start outside every group. <C>await ctx.inGroup(id)</C> gives you the same <C>ctx</C> inside one, and <C>ctx.groups.list()</C> lists them.</P>
      <H>Rules to remember</H>
      <List
        items={[
          <>The server acts as the app: it can see and change every document. Check <C>ctx.user</C> and their role before doing something for someone.</>,
          <>Pass <C>{"{ as: ctx.user.id }"}</C> when saving so the document belongs to that person. Without it, it belongs to the app's owner.</>,
          <>Collections must still be listed in <C>lineform.json</C>. <C>fetch</C> works only for hosts in <C>connects</C>.</>,
          <>Imports: <C>@lineform/server</C>, <C>zod</C> and <C>date-fns</C>. No React, SDK or browser APIs.</>,
          <>Each request gets about 50 ms of computing and 20 outside calls (waiting on data doesn't count), and a body up to 1 MB.</>,
          <>Live previews and drafts run the server against test data.</>,
          <>Everything the server writes reaches everyone's screen live.</>,
        ]}
      />
    </>
  );
}

function Accounts() {
  const apps = [
    { name: "Turns", color: "#0d9488" },
    { name: "Ballot", color: "#7c3aed" },
    { name: "Marquee", color: "#d99a1e" },
  ];
  return (
    <>
      <P>Everyone has one {NAME} account, and it's their sign-in for every app. Apps never have sign-up screens, passwords or accounts of their own: the moment someone opens your app, you know who they are.</P>
      <Figure caption="One account, signed in to every app it's shared with">
        <div className="flex items-center justify-center gap-4">
          <div className="flex items-center gap-2.5 rounded-2xl bg-tile px-4 py-3 ring-1 ring-line">
            <span className="grid size-9 place-items-center rounded-full bg-amber-500 font-bold text-white">A</span>
            <div>
              <p className="text-[14px] font-bold">Alex</p>
              <p className="text-[12px] text-muted">{NAME} account</p>
            </div>
          </div>
          <svg width="44" height="96" viewBox="0 0 44 96" className="shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2 48 C 22 48, 22 12, 42 12" /><path d="M2 48 H 42" /><path d="M2 48 C 22 48, 22 84, 42 84" />
          </svg>
          <div className="space-y-2">
            {apps.map((a) => (
              <div key={a.name} className="flex items-center gap-2 rounded-xl bg-tile px-3 py-2 ring-1 ring-line">
                <span className="size-5 rounded-md" style={{ background: a.color }} />
                <span className="text-[13.5px] font-semibold">{a.name}</span>
              </div>
            ))}
          </div>
        </div>
      </Figure>
      <H>Who's using the app</H>
      <Code lang="ts">{`lineform.user;          // { id, displayName, picture }: always there, no sign-in code
lineform.app.role;      // "owner", "admin" or "member"
// Everyone in the app: [{ id, name, picture, role, isYou }]
const people = await lineform.members();`}</Code>
      <P>Every document remembers who wrote it (<C>ownerId</C>), and it matches these ids, so showing "done by Sam" is one lookup.</P>
      <H>Sharing an app</H>
      <P>Share from the app page: invite someone by email or make an invite link. Someone invited by email sees it on their Home page and is in once they accept. Everyone in the app has a role:</P>
      <Table
        head={["Role", "Can"]}
        rows={[
          ["Owner", "everything, including deleting the app"],
          ["Admin", "change the app, make versions live, manage people"],
          ["Member", "use it, and ask for changes"],
        ]}
      />
      <H>Friends</H>
      <P>Friends are for all of {NAME}, with or without an app in common. Add someone with your link or QR code on the People page, or ask a person you share an app with. Both of you agree first. Being friends doesn't show anyone what you have inside apps.</P>
      <H>Profiles</H>
      <P>Your profile has your name, picture, a line about you and the apps you choose to show. Friends see all of it, and can ask you for an app. People who only share an app with you see your name and picture. No app shows until you've chosen, and you can hide any of them in your account.</P>
      <P>An app's owner can keep it off everyone's profile: on the app page, turn off <b>Show on people's profiles</b>.</P>
      <P>Apps get each person's picture with their name (<C>picture</C>, an address or null). They aren't told who is friends with whom.</P>
      <P>Anyone can remove an app from their apps, and be invited again later. How an app shares (everyone together, separate groups, or people you're connected with) and how people add and connect inside it is on <A to="/docs/sharing">Sharing and people</A>.</P>
    </>
  );
}

function Outside() {
  return (
    <>
      <P>Apps can't reach other sites unless they say so in <C>lineform.json</C>. People see the list in the app's info.</P>
      <H>Sites without a key</H>
      <Code lang="lineform.json">{`"connects": ["nominatim.openstreetmap.org", "*.tile.openstreetmap.org"]`}</Code>
      <P>Then use <C>fetch</C> as usual.</P>
      <H>Services with a key</H>
      <P>Declare the service, then add the key on the app page. {NAME} keeps the key and adds it to each request, so it never reaches the app or anyone's phone.</P>
      <Code lang="lineform.json">{`"services": {
  "weather": {
    "url": "https://api.example.com",
    "key": { "header": "Authorization", "prefix": "Bearer " }
  }
}`}</Code>
      <Code lang="ts">{`const res = await lineform.services.fetch("weather", "/forecast?city=Boston");`}</Code>
      <H>Other apps' data</H>
      <P>An app can offer a <C>shared</C> or <C>readonly</C> collection to your other apps with <C>"exports"</C>; they read it with <C>lineform.apps.read(appId, collection)</C> after listing it in <C>"reads"</C>.</P>
      <H>Location</H>
      <Code lang="ts">{`// "device": ["location"] in lineform.json
const { latitude, longitude } = await lineform.location.get();`}</Code>
      <P>The first time, {NAME} asks the person whether this app may have it. If they say no, it throws <C>permission_denied</C>, so offer a way to type a place.</P>
    </>
  );
}

function Native() {
  return (
    <>
      <P>On iPhone these are the real system features; on the web {NAME} does the closest thing.</P>
      <H>Haptics</H>
      <Code lang="ts">{`lineform.haptics.impact("light");          // something physical: tapping Done
lineform.haptics.notification("success");  // an outcome: success, warning, error
lineform.haptics.selection();              // changing a choice`}</Code>
      <P>Use them sparingly. The <A to="/docs/kit">UI kit</A>'s controls already include them.</P>
      <H>Dialogs</H>
      <Code lang="ts">{`const answer = await lineform.ui.dialog({
  title: "Delete this chore?",
  message: "Its history goes too.",
  buttons: [
    { id: "cancel", label: "Cancel", style: "cancel" },
    { id: "delete", label: "Delete", style: "destructive" },
  ],
});
if (answer === "delete") …`}</Code>
      <P><C>alert</C> and <C>confirm</C> are blocked; use this. Add <C>kind: "sheet"</C> for an action sheet.</P>
      <H>Sharing</H>
      <Code lang="ts">{`await lineform.ui.share({ text: "Join our house on Turns", url: inviteLink });`}</Code>
      <H>Links out</H>
      <Code lang="ts">{`await lineform.ui.open("https://maps.google.com/?q=Hudson+Deli");`}</Code>
      <P>Opens a website or map from a tap, in its own app if the phone has it. <C>target="_blank"</C> and <C>window.open</C> are blocked.</P>
      <H>Photos</H>
      <Code lang="ts">{`const [photo] = await lineform.photos.pick({ camera: true });   // a File, resized on iPhone`}</Code>
      <P>Call it from a tap. Storing photos is coming with file uploads; for now show them or send them to a service.</P>
      <H>The corner button</H>
      <P>On iPhone, {NAME} shows your app's icon in the top-right corner (tap for the menu, hold to switch apps). Keep it clear with <C>padding-top: max(24px, var(--lineform-capsule-height, 0px))</C>, or pad your top row with <C>var(--lineform-capsule-width, 0px)</C>. The kit's <C>Navigator</C> handles it for you.</P>
    </>
  );
}

function Cards() {
  // The library cuts a notch from each card's bottom-right corner for the app's icon (CARD_NOTCH in @lineform/contracts).
  const Shape = ({ w, h, notch, label, size }: { w: number; h: number; notch: number; label: string; size: string }) => (
    <div className="text-center">
      <div className="relative" style={{ width: w, height: h }}>
        <div className="absolute inset-0 overflow-hidden rounded-[18px] bg-gradient-to-br from-teal-500 to-teal-700 p-3 text-left text-white" style={{ clipPath: `polygon(0 0, 100% 0, 100% calc(100% - ${notch + 5}px), calc(100% - ${notch + 5}px) calc(100% - ${notch + 5}px), calc(100% - ${notch + 5}px) 100%, 0 100%)` }}>
          <p className="text-[11px] font-semibold opacity-75">main area</p>
          <p className="mt-1 font-bold leading-tight" style={{ fontSize: w > 200 ? 22 : 16 }}>Dishes</p>
          <p className="text-[12px] opacity-80">20:00</p>
          <p className="absolute bottom-3 left-3 text-[11px] opacity-80" style={{ right: notch + 10 }}>footer · 2 of 4 done</p>
        </div>
        <span className="absolute right-0 bottom-0 grid place-items-center rounded-[10px] bg-teal-900 text-[10px] font-bold text-white" style={{ width: notch, height: notch }}>icon</span>
      </div>
      <p className="mt-2 text-[12.5px] font-semibold">{label}</p>
      <p className="text-[11.5px] text-muted">{size}</p>
    </div>
  );
  const Step = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
    <div className="flex gap-3">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-brand text-[13px] font-bold text-white">{n}</span>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{title}</p>
        {children}
      </div>
    </div>
  );
  return (
    <>
      <P>The library shows each app as a card: a small picture of the one thing that matters right now, like the chore that's next tonight. You draw it; nothing on it can be tapped. Without one, the library shows a snapshot of your app.</P>
      <Figure caption="Two sizes. The app's icon sits in a notch the library cuts from the corner">
        <div className="flex flex-wrap items-end justify-center gap-6">
          <Shape w={280} h={189} notch={42} label="Wide" size="350 × 236, the app used last" />
          <Shape w={134} h={157} notch={34} label="Small" size="167 × 196" />
        </div>
      </Figure>
      <H>Make one in three steps</H>
      <div className="my-4 space-y-5">
        <Step n={1} title="Say what data it needs, in lineform.json">
          <Code lang="lineform.json">{`"card": { "data": {
  "chores": { "collection": "chores", "orderBy": "at" },
  "today":  { "collection": "done", "where": { "date": "{date}" } }
} }`}</Code>
          <p className="text-[14px] text-muted">Up to 5 queries. <C>{"{date}"}</C> is today in the viewer's time zone and <C>{"{me}"}</C> is the viewer. The library fetches it all in one go, under the normal access rules.</p>
        </Step>
        <Step n={2} title="Draw it in src/card.tsx">
          <Code lang="src/card.tsx">{`import { CardLayout, type CardProps, type Doc } from "@lineform/card";

type Chore = { name: string; at: string };
type Data = {
  chores: Doc<Chore>[] | null;
  today: Doc<{ choreId: string }>[] | null;
};

export default function Card({ data, size }: CardProps<Data>) {
  const done = new Set((data.today ?? []).map((d) => d.choreId));
  const next = (data.chores ?? []).find((c) => !done.has(c.id));
  const big = size === "wide" ? "text-3xl" : "text-xl";
  return (
    <CardLayout
      className="bg-teal-600 text-white"
      footer={<p>{done.size} done today</p>}
    >
      <p className={\`\${big} font-bold\`}>{next?.name ?? "All done"}</p>
    </CardLayout>
  );
}`}</Code>
          <p className="text-[14px] text-muted"><C>CardLayout</C> keeps the notch clear and puts the footer beside the icon. React and Tailwind, with your app's own theme.</p>
        </Step>
        <Step n={3} title="Look at it">
          <p className="text-[14px] text-muted">Open the code editor's preview and switch to the card, with test data or none. Save a version, and the library shows it.</p>
        </Step>
      </div>
      <List
        items={[
          <>Handle empty data (<C>null</C>, <C>[]</C>) with an inviting card, not a blank one.</>,
          <>Images only from hosts in <C>connects</C>. No buttons, no fetching, no effects: it's a picture.</>,
          <>Full-bleed pictures (a map, a poster) can skip <C>CardLayout</C>; keep important things out of the corner.</>,
        ]}
      />
    </>
  );
}

function Reminders() {
  return (
    <>
      <P>On iPhone, apps can set daily reminders that repeat until something's done, with a button right on the lock screen. In Turns: at 8 pm, "Your turn: dishes", again every half hour until someone taps Done.</P>
      <Code lang="ts">{`await lineform.reminders.set({
  id: "dishes",                                          // a-z, 0-9 and -
  title: "Your turn: dishes",
  body: "Tap Done when they're put away",
  firstAt: "20:00",                                      // every day, local time
  repeatEveryMinutes: 30,
  maxPerDay: 4,
  doneWhen: { collection: "done", id: "dishes-{date}" }, // stops once this exists
  action: {
    label: "Done",
    set: {
      collection: "done",
      id: "dishes-{date}",
      data: { choreId: "dishes", date: "{date}" },
    },
  },
});`}</Code>
      <List
        items={[
          <><C>{"{date}"}</C> becomes that day's date and <C>{"{now}"}</C> the moment the button is tapped.</>,
          <>Tapping Done on the lock screen writes the document without opening the app, and everyone's list updates.</>,
          <>When the app marks it done itself, call <C>{"lineform.reminders.markDone(\"dishes\")"}</C> to stop today's repeats. <C>remove</C> deletes the reminder.</>,
          <>On the web these calls do nothing; <C>lineform.reminders.supported</C> is false there.</>,
        ]}
      />
    </>
  );
}

function Limits() {
  return (
    <>
      <P>These are per app unless they say otherwise. They're generous for personal and group apps and will change as {NAME} grows.</P>
      <Table
        head={["What", "Limit"]}
        rows={[
          ["A document", "64 KB"],
          ["Documents", "10,000 per app (real data and test data counted separately)"],
          ["One query", "up to 100 documents; page with nextCursor for more"],
          ["Library card data", "5 queries, up to 20 documents each"],
          ["App source", "2 MB"],
          ["Built app", "10 MB, 100 files, 5 MB per file"],
          ["Server request", "about 50 ms of computing, 20 outside calls, 1 MB body"],
          ["Sites an app connects to", "20"],
          ["Open requests", "100"],
          ["Your ideas", "500"],
          ["Phone preview build", "10 MB"],
        ]}
      />
    </>
  );
}

function Help() {
  return (
    <>
      <Table
        head={["You see", "What to do"]}
        rows={[
          [<C>unknown_collection</C>, <>Add the collection to <C>"collections"</C> in <C>lineform.json</C> and save a new version.</>],
          [<>A site is blocked</>, <>Add its hostname to <C>"connects"</C>. For APIs with a key, use <C>"services"</C> instead.</>],
          [<C>missing_key</C>, <>The app uses a service whose key isn't set: add it on the app page under Connections.</>],
          [<C>no_server</C>, <>This version has no <C>server/index.ts</C>.</>],
          [<>The server answers 500</>, <>Your server code threw an error. The Log on the app page, under Server, has the message and the line.</>],
          [<C>server_failed</C>, <>The server ran past its limits (about 50 ms of computing, 20 outside calls) or couldn't load. Do less per request, or split the work.</>],
          [<>"This app didn't start"</>, <>Keep <C>import "@lineform/sdk"</C> in <C>src/main.tsx</C>. Otherwise it's a bug in that version: go back to the previous one from the app page.</>],
          [<>A build error</>, <>The message has the file and line. If it's about an npm package, it says why that one can't be used (<A to="/docs/files">An app's files</A>).</>],
          [<>The page scrolls and the console warns</>, <>A screen doesn't fit. Put the long part in a <C>Scroll</C> (<A to="/docs/kit">UI kit</A>).</>],
          [<>Data you changed doesn't show</>, <>Drafts use test data and live versions use real data. Check which one you're looking at.</>],
          [<C>quota_exceeded</C>, <>The app reached a limit (<A to="/docs/limits">Limits</A>).</>],
        ]}
      />
    </>
  );
}

// --- UI kit ---

let built: Promise<string> | null = null;
const buildDemos = () =>
  (built ??= buildInWorker(KIT_DEMO_FILES).then((r) => {
    if (!r.ok) throw new Error(r.errors.join("\n"));
    return previewDocument(r.files, location.origin, []);
  }));

function Demo({ id }: { id: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    buildDemos().then((h) => setHtml(h.replace("<html", `<html data-demo="${id}"`)), (e: Error) => setError(e.message));
  }, [id]);
  return (
    <div className="relative h-[460px] w-[260px] shrink-0 overflow-hidden rounded-[26px] bg-[#f2f2f7] shadow-[0_24px_48px_-28px_rgba(0,0,0,0.45)] ring-[6px] ring-[#16161a]">
      {html ? (
        <iframe title={`${id} demo`} srcDoc={html} sandbox="allow-scripts" className="h-full w-full border-0" />
      ) : (
        <div className="grid h-full place-items-center px-6 text-center text-[12px] text-slate-400">{error ?? "Starting…"}</div>
      )}
    </div>
  );
}

const KIT: { id: string; name: string; text: ReactNode; code: string }[] = [
  { id: "screen", name: "Screen and Scroll", text: "A screen that fits the phone and never scrolls itself; the Scroll inside takes the space that's left.", code: `<Screen className="p-4">\n  <h1>Today</h1>\n  <Scroll>{entries}</Scroll>\n  <AddButton />\n</Screen>` },
  { id: "navigator", name: "Navigator", text: "A stack of screens: push one in from the right, drag from the left edge to go back.", code: `const nav = useNavigator();\nnav.push(<Chore id={id} />, { title: "Dishes" });` },
  { id: "sheet", name: "Sheet", text: "A bottom sheet with stops. Drag between them, flick down to close.", code: `<Sheet open={open} onClose={close} detents={[0.45, 0.9]}>\n  …\n</Sheet>` },
  { id: "swipe", name: "SwipeRow", text: "Actions behind a list row, like Mail. A full swipe runs the first.", code: `<SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: remove }]}>\n  <Row />\n</SwipeRow>` },
  { id: "tabbar", name: "TabBar", text: "Tabs on the bottom edge, above the home indicator.", code: `<TabBar value={tab} onChange={setTab}\n  tabs={[{ id: "home", label: "Home", icon: <House /> }, …]} />` },
  { id: "segmented", name: "Segmented", text: "One of a few options, with a sliding thumb.", code: `<Segmented value={range} onChange={setRange}\n  options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }]} />` },
  { id: "toggle", name: "Toggle", text: "An on/off switch.", code: `<Toggle checked={on} onChange={setOn} label="Reminders" />` },
  { id: "stepper", name: "Stepper", text: "Plus and minus for small numbers.", code: `<Stepper value={cups} onChange={setCups} min={0} max={12} />` },
  { id: "toast", name: "Toasts", text: "A short message with an optional action, like Undo.", code: `const toast = useToast();   // inside <ToastProvider>\ntoast("Chore deleted", { action: { label: "Undo", onAction: undo } });` },
  { id: "pull", name: "PullToRefresh", text: "Drag down at the top to refresh.", code: `<PullToRefresh onRefresh={reload}>{list}</PullToRefresh>` },
];

function Kit() {
  return (
    <>
      <P>
        <C>@lineform/ui</C> has the pieces that make an app feel native on iPhone: real gestures and springs, haptics on the phone, and light and dark built in. Everything here is running; try it. Import what you need:
      </P>
      <Code lang="tsx">{`import {
  Screen, Scroll, Navigator, useNavigator, Sheet, SwipeRow, TabBar,
  Segmented, Toggle, Stepper, ToastProvider, useToast, PullToRefresh,
} from "@lineform/ui";`}</Code>
      <P>Theme it from your CSS: <C>--lineform-accent</C> (buttons, selection), <C>--lineform-screen</C> and <C>--lineform-sheet</C> (backgrounds), <C>--lineform-row</C>, <C>--lineform-switch</C> and <C>--lineform-thumb</C>.</P>
      <div className="space-y-12 pt-4 xl:w-[860px]">
        {KIT.map((k) => (
          <section key={k.id} id={k.id} className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <Demo id={k.id} />
            <div className="min-w-0 flex-1 pt-2">
              <h2 className="text-[20px] font-bold tracking-tight">{k.name}</h2>
              <p className="mt-1 text-muted">{k.text}</p>
              <Code lang="tsx">{k.code}</Code>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
