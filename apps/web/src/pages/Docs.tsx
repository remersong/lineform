// Docs: how to make Euclid apps, for people (Claude reads the same rules from the template's CLAUDE.md). Guides as pages
// with their own list on the left; the UI kit page runs every component live in a phone-sized frame.
import { NAME } from "../brand";
import { previewDocument } from "@euclid/shell-kit";
import { Check, Copy } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { buildInWorker } from "../build/client";
import { KIT_DEMO_FILES } from "../docs/kit-demo";
import { Link, navigate } from "../router";
import { useWorkspace, Workspace } from "../shell";

const PAGES = [
  { group: "Basics", id: "start", title: "Getting started", body: Start },
  { group: "Basics", id: "files", title: "An app's files", body: Files },
  { group: "Basics", id: "versions", title: "Versions and testing", body: Versions },
  { group: "Concepts", id: "accounts", title: "Accounts and people", body: Accounts },
  { group: "Concepts", id: "data", title: "The database", body: Data },
  { group: "Concepts", id: "access", title: "Who sees what", body: Access },
  { group: "Concepts", id: "cards", title: "Library cards", body: Cards },
  { group: "Concepts", id: "live", title: "Live updates", body: Live },
  { group: "Concepts", id: "backend", title: "Backend", body: Backend },
  { group: "Features", id: "sharing", title: "Sharing and people", body: Sharing },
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
  return (
    <Workspace>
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
    </Workspace>
  );
}

const H = ({ children }: { children: ReactNode }) => <h2 className="mt-9 mb-2 text-[20px] font-bold tracking-tight">{children}</h2>;
const P = ({ children }: { children: ReactNode }) => <p className="my-3">{children}</p>;
const C = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-ink/[0.06] px-1.5 py-0.5 font-mono text-[0.86em]">{children}</code>;
const A = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="font-semibold text-brand hover:underline">{children}</Link>;
const List = ({ items }: { items: ReactNode[] }) => <ul className="my-3 list-disc space-y-1.5 pl-5 marker:text-muted">{items.map((it, i) => <li key={i}>{it}</li>)}</ul>;

function Code({ children, lang }: { children: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-4">
      <pre className="overflow-x-auto rounded-[16px] bg-[#16161a] px-5 py-4 font-mono text-[13px] leading-[1.6] text-[#e8e8ec]">
        {lang && <span className="mb-1 block text-[11px] font-semibold text-white/40">{lang}</span>}
        {children.trim()}
      </pre>
      <button
        aria-label="Copy"
        onClick={() => navigator.clipboard.writeText(children.trim()).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
        className="absolute top-3 right-3 grid size-8 place-items-center rounded-[9px] bg-white/10 text-white/70 opacity-0 transition group-hover:opacity-100 hover:text-white"
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}

/** A diagram with a caption: concepts are easier to see than to read. */
function Figure({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <figure className="my-6 rounded-[20px] bg-surface px-4 pt-6 pb-4 ring-1 ring-line">
      {children}
      <figcaption className="mt-4 text-center text-[13px] text-muted">{caption}</figcaption>
    </figure>
  );
}

function Table({ rows, head }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="my-4 overflow-x-auto rounded-[16px] bg-tile ring-1 ring-line">
      <table className="w-full text-left text-[14px]">
        <thead>
          <tr>{head.map((h) => <th key={h} className="px-4 py-2.5 font-semibold text-muted">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="px-4 py-2.5 align-top">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Start() {
  const { newApp } = useWorkspace();
  return (
    <>
      <P>A {NAME} app is a small React app, with an optional backend. {NAME} runs both, signs people in, stores the data and keeps it in sync, so there's nothing to host.</P>
      <P>The examples on these pages build one app, <b>Turns</b>: a household's chores and whose turn it is. Chores are shared, the app reminds you when it's your turn, the card shows tonight's chores, and when someone taps Done it disappears from everyone's list.</P>
      <H>Make one with Claude</H>
      <P>Add {NAME} to Claude as a connector, then describe the app. Claude builds it, saves it as a new version and can make it live and share it.</P>
      <Code>{`${location.origin}/mcp`}</Code>
      <H>Make one on your computer</H>
      <P>
        <button onClick={newApp} className="font-semibold text-brand hover:underline">New app</button> → <b>Download the template</b>. It's a working app with data already wired up, plus a
        <C>CLAUDE.md</C> so Claude Code knows the rules. Change it, then drop the folder or zip back into New app. It becomes version 1, which {NAME} builds and you make live from the app page.
      </P>
      <P>If you use the terminal, the CLI does the same and keeps a folder in sync:</P>
      <Code lang="terminal">{`euclid login
euclid create "Turns"
cd turns
euclid deploy --promote     # build here, upload, and make it live
euclid deploy               # or upload as a draft to try first`}</Code>
      <P>The desktop app does all of this with buttons, plus a live preview as you edit.</P>
      <H>Change one in the browser</H>
      <P>Open an app's page from <A to="/apps">Apps</A> and choose <b>Edit code</b>. The editor shows a live preview as you type and saves a draft when you're ready.</P>
      <H>See a complete example</H>
      <P>Ballot, the polling app in the repo at <C>examples/ballot</C>, is a complete working app built from these pieces: a backend that counts private votes, live updates, the UI kit and a library card.</P>
    </>
  );
}

function Files() {
  return (
    <>
      <Code lang="layout">{`euclid.json      name, icon, color, collections, what it connects to
index.html
src/main.tsx     starts the app (keep import "@euclid/sdk")
src/data.ts      the app's data layer: types, hooks to read, functions to write
src/App.tsx      the screens
src/card.tsx     the library card (optional)
server/index.ts  the app's backend (optional)`}</Code>
      <P>Only <C>euclid.json</C>, <C>index.html</C>, <C>src/</C> and <C>server/</C> are uploaded. Styling is Tailwind; imports are limited to React, <C>@euclid/sdk</C>, <C>@euclid/ui</C>, <C>lucide-react</C>, <C>date-fns</C>, <C>clsx</C>, <C>recharts</C> and <C>zod</C>.</P>
      <H>euclid.json</H>
      <Code lang="euclid.json">{`{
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
      <P>A new version starts as a draft. Nobody sees it until you make it live. Open it to try it first: drafts use <b>test data</b>, kept apart from the real data, so trying a version can't break anything people rely on. The app page shows each version, who saved it (you, Claude, the CLI) and its note.</P>
      <H>Making it live</H>
      <P>On the app page, <b>Use this version</b> makes a draft live for everyone. If it breaks, <b>Go back to the previous version</b> puts the old one back in one tap; the broken version stays in the list.</P>
      <H>Test data</H>
      <P>The app page has a data viewer: look at real data (read only) or test data, which you can edit or reset. Your app's server runs against test data while you try a draft, too.</P>
      <H>Problems</H>
      <P>Errors people hit are recorded with the version and how many people it affected, and shown on the app page and in Activity on <A to="/">Home</A>. Claude can read them too, to fix them.</P>
      <H>Requests</H>
      <P>Anyone in an app can ask for a change on <A to="/requests">Requests</A>. The people who make the app see them there and mark them done.</P>
    </>
  );
}

function Data() {
  return (
    <>
      <P>Every app gets its own database, ready to use: nothing to set up, host or connect. It holds <b>collections</b> (like folders) of <b>documents</b> (small JSON objects). You list the collections in <C>euclid.json</C>; {NAME} stores them, keeps them in sync on every device and enforces <A to="/docs/access">who sees what</A>.</P>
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
await euclid.data.insert("notes", { text: "Buy dish soap" });      // a new document
await euclid.data.set("chores", "dishes", { name: "Dishes", at: "20:00" }); // own id
await euclid.data.update("chores", "dishes", { at: "20:30" });     // change some fields
await euclid.data.remove("chores", "dishes");`}</Code>
      <P>Keep these in <C>src/data.ts</C>, like the template, so screens just call them.</P>
      <H>Finding things</H>
      <Code lang="ts">{`const page = await euclid.data.query("done", {
  where: { choreId: "dishes", date: { gte: "2026-12-01" } },
  orderBy: "-date",
  limit: 50,
});`}</Code>
      <P>A plain value means equal; or use <C>ne</C>, <C>gt</C>, <C>gte</C>, <C>lt</C>, <C>lte</C>, <C>in</C>. Sort with <C>-</C> for newest first. Up to 100 at a time, with <C>page.nextCursor</C> for more.</P>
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
          <>A collection that isn't in <C>euclid.json</C> fails with <C>unknown_collection</C>.</>,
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
    private: "Each person's own. Nobody else sees it, not even the app's owner.",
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
      <P>Each collection has one <C>access</C> setting in <C>euclid.json</C>, and {NAME} enforces it on every read and write. Pick one to see what it means for a document Sam wrote:</P>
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
      <List
        items={[
          <>In <C>readonly</C>, members can't write at all, so documents there come from owners and admins.</>,
          <>An app's <A to="/docs/backend">server</A> acts as the app and can see everything, so it can count private votes or check rules. It's yours to keep honest.</>,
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
      <Code lang="tsx">{`import { useLive } from "@euclid/sdk/react";

useLive(["chores", "done"], refresh);   // refresh when either collection changes`}</Code>
      <P>Outside React: <C>{"const off = euclid.data.onChange(\"done\", refresh)"}</C>, and call <C>off()</C> to stop.</P>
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
      <Code lang="server/index.ts">{`import { route, type Server } from "@euclid/server";

export default {
  requests: route({
    // Who has done how many chores this month, so the app can say whose turn is fair
    "GET /tally": async (request, ctx) => {
      const page = await ctx.data.query("done", {
        where: { date: { gte: "2026-12-01" } },
        limit: 100,
      });
      const counts: Record<string, number> = {};
      for (const d of page.items) counts[d.ownerId] = (counts[d.ownerId] ?? 0) + 1;
      return Response.json(counts);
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
      <Code lang="ts">{`const res = await euclid.server.fetch("/tally");
const counts = await res.json();   // { "<person id>": 9, … }`}</Code>
      <H>What the server gets</H>
      <Table
        head={["", "What it is"]}
        rows={[
          [<C>ctx.user</C>, `who called: id, name and role, checked by ${NAME}`],
          [<C>ctx.data</C>, "get, query, count, insert, set, update, remove: every document in the app, whatever the access mode"],
          [<C>ctx.params</C>, <>the <C>:name</C> parts of the path</>],
          [<C>fetch</C>, <>sites listed in <C>connects</C>, and <C>services</C> with their keys</>],
        ]}
      />
      <H>Sending data both ways</H>
      <Code lang="src/data.ts">{`export async function markDone(choreId: string) {
  const res = await euclid.server.fetch(\`/chores/\${choreId}/done\`, {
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
          <><b>Rules before saving:</b> check the input and the caller, then write with <C>{"{ as: ctx.user.id }"}</C>. Writes from the app itself can't be stopped by the server, so for strict rules have the app write only through the server.</>,
          <><b>Cleaning up:</b> when something is deleted, the server can delete what belongs to it, even other people's private documents.</>,
        ]}
      />
      <H>Rules to remember</H>
      <List
        items={[
          <>The server acts as the app: it can see and change every document. Check <C>ctx.user</C> and their role before doing something for someone.</>,
          <>Pass <C>{"{ as: ctx.user.id }"}</C> when saving so the document belongs to that person. Without it, it belongs to the app's owner.</>,
          <>Collections must still be listed in <C>euclid.json</C>. <C>fetch</C> works only for hosts in <C>connects</C>.</>,
          <>Imports: <C>@euclid/server</C>, <C>zod</C> and <C>date-fns</C>. No React, SDK or browser APIs.</>,
          <>Each request gets about 50 ms of computing and 20 outside calls (waiting on data doesn't count), and a body up to 1 MB.</>,
          <>Drafts run their server against test data. The editor's live preview doesn't run the server yet: save a draft and try it.</>,
          <>Everything the server writes reaches everyone's screen live.</>,
          <>Webhooks, scheduled jobs and secrets are coming next.</>,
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
      <Code lang="ts">{`euclid.user;          // { id, displayName }: always there, no sign-in code
euclid.app.role;      // "owner", "admin" or "member"
// Everyone in the app: [{ id, name, role, isYou }]
const people = await euclid.members();`}</Code>
      <P>Every document remembers who wrote it (<C>ownerId</C>), and it matches these ids, so showing "done by Sam" is one lookup.</P>
      <H>Sharing an app</H>
      <P>Share from the app page: add someone by email or make an invite link. Everyone who joins is in the app together, with a role:</P>
      <Table
        head={["Role", "Can"]}
        rows={[
          ["Owner", "everything, including deleting the app"],
          ["Admin", "change the app, make versions live, manage people"],
          ["Member", "use it, and ask for changes"],
        ]}
      />
      <H>Connections</H>
      <P>Sharing connects people. Everyone sees their connections on their People page and can share any app with them in a tap, or remove one (nobody leaves an app). Apps never get a list of anyone's connections.</P>
      <P>How an app shares (one group or many, who sees whose data, who connects with whom) and how people add and connect inside it is on <A to="/docs/sharing">Sharing and people</A>.</P>
    </>
  );
}

type Mode = "together" | "community" | "circles" | "spaces" | "solo";
const MODES: { id: Mode; label: string; for: string; text: string }[] = [
  { id: "together", label: "together", for: "A family list, a group's polls", text: "One small group. Everyone sees everything, and everyone who joins is connected with everyone in it. The default." },
  { id: "community", label: "community", for: "An open, growing community", text: "Everyone with the app sees everything. Joining connects you only with whoever shared it, so People pages don't fill with strangers." },
  { id: "circles", label: "circles", for: "A closed community", text: "You see your own data and that of people you're connected with in this app. Connecting inside the app is how you see more." },
  { id: "spaces", label: "spaces", for: "Each household's list", text: "Separate groups in one app, each with its own people and data. A personal space is made the first time someone opens it." },
  { id: "solo", label: "solo", for: "Journals, trackers", text: "Personal. It can't be shared." },
];
const DEMO = [
  { id: "you", name: "You", color: "#c2410c" },
  { id: "sam", name: "Sam", color: "#0d9488", note: "shared it with you" },
  { id: "alex", name: "Alex", color: "#7c3aed" },
  { id: "dana", name: "Dana", color: "#2563eb" },
];
/** For the picker: whether you see each person's posts, and whether you're connected. */
function demoRules(mode: Mode, id: string) {
  if (id === "you") return { sees: true, connected: false, space: "Your space" };
  const sees = mode === "together" || mode === "community" || (mode === "circles" && id === "sam") || (mode === "spaces" && id === "sam");
  const connected = mode === "together" || ((mode === "community" || mode === "circles" || mode === "spaces") && id === "sam");
  return { sees, connected, space: id === "sam" ? "Your space" : "Their space" };
}

function Sharing() {
  const [mode, setMode] = useState<Mode>("circles");
  const m = MODES.find((x) => x.id === mode)!;
  const people = mode === "solo" ? DEMO.slice(0, 1) : DEMO;
  return (
    <>
      <P>Every app built on {NAME} uses {NAME} accounts, and {NAME} keeps who's in the app and who's connected with whom. You choose how the app shares, with one line, and pick how much of the people screens you draw. There are no tables, invite systems or sign-ups to build.</P>
      <H>1. Choose how the app shares</H>
      <P>One line in <C>euclid.json</C>. Your code is the same in every mode: read and write with the SDK as usual, and {NAME} decides what each person sees.</P>
      <Figure caption="Pick a mode: whose posts you see, and who you're connected with">
        <div className="space-y-4">
          <div className="flex flex-wrap justify-center gap-1.5">
            {MODES.map((x) => (
              <button key={x.id} onClick={() => setMode(x.id)} className={`h-8 rounded-full px-3 font-mono text-[13px] font-semibold ${mode === x.id ? "bg-ink text-surface" : "bg-tile ring-1 ring-line"}`}>
                {x.label}
              </button>
            ))}
          </div>
          <div className={mode === "spaces" ? "grid grid-cols-2 gap-3" : "grid grid-cols-2 gap-2 sm:grid-cols-4"}>
            {(mode === "spaces" ? ["Your space", "Their space"] : [null]).map((box) => (
              <div key={box ?? "all"} className={box ? "rounded-2xl p-2 ring-1 ring-dashed ring-line" : "contents"}>
                {box && <p className="px-1 pb-1.5 text-[11.5px] font-semibold text-muted">{box}</p>}
                <div className={box ? "grid gap-2" : "contents"}>
                  {people
                    .filter((p) => !box || demoRules(mode, p.id).space === box)
                    .map((p) => {
                      const r = demoRules(mode, p.id);
                      return (
                        <div key={p.id} className={`rounded-2xl bg-tile p-3 ring-1 ring-line transition ${r.sees ? "" : "opacity-45"}`}>
                          <div className="flex items-center gap-2">
                            <span className="grid size-8 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: p.color }}>{p.name[0]}</span>
                            <div className="min-w-0">
                              <p className="text-[14px] font-bold">{p.name}</p>
                              {p.note && <p className="truncate text-[11px] text-muted">{p.note}</p>}
                            </div>
                          </div>
                          <p className="mt-2 text-[12px] font-medium">{p.id === "you" ? "Your posts" : r.sees ? "You see their posts" : "You don't see theirs"}</p>
                          {p.id !== "you" && <p className={`text-[12px] ${r.connected ? "font-semibold text-brand" : "text-muted"}`}>{r.connected ? "Connected" : mode === "circles" ? "Connect to see theirs" : "Not connected"}</p>}
                        </div>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-2xl bg-tile p-3 ring-1 ring-line">
            <p className="text-[14px]"><b>{m.for}.</b> {m.text}</p>
            <p className="mt-1.5 font-mono text-[12.5px] text-muted">"sharing": "{m.id}"</p>
          </div>
        </div>
      </Figure>
      <P><C>private</C>, <C>collect</C> and <C>readonly</C> collections work the same in every mode; the mode decides who sees <C>shared</C> ones. Connections in a circles app count per app: being connected through another app doesn't show anyone your posts here.</P>
      <H>2. Let people add and connect inside the app</H>
      <P><C>useMembers()</C> gives everyone in the app with how you stand with each, and refreshes by itself when people join, leave or connect. Then pick how much of the screen you draw.</P>
      <Table
        head={["You want", "Call", "You draw"]}
        rows={[
          [`${NAME}'s screen`, <C>euclid.people.open()</C>, "nothing"],
          ["It in your words", <C>{`open({ title, message })`}</C>, "nothing (it uses your app's color)"],
          ["Your own screen", <C>request · accept · decline · disconnect</C>, "the whole list"],
        ]}
      />
      <Code lang="tsx">{`// Lineform's people screen: everyone, requests to answer, Connect, Add people
euclid.people.open({ title: "Your circle", message: "Connect to see each other's picks." });

// Or your own: draw it from useMembers(), and Lineform does the connecting
const people = useMembers();   // [{ id, name, role, isYou, connection }]
{people?.map((p) =>
  p.connection === "incoming" ? <button onClick={() => euclid.people.accept(p.id)}>Accept</button>
  : p.connection === "none"   ? <button onClick={() => euclid.people.request(p.id)}>Connect</button>
  : null)}`}</Code>
      <P><C>connection</C> is <C>"connected"</C>, <C>"requested"</C> (you asked), <C>"incoming"</C> (they asked), <C>"none"</C> or <C>"you"</C>. The calls act at once, and {NAME} shows a short notice like "Connected with Sam", so nothing happens without people knowing. <C>disconnect(id)</C> stops it in this app only. <C>euclid.people.requests()</C> lists requests made in the app.</P>
      <P>Two more, both {NAME}'s screens: <C>euclid.people.invite()</C> is "Add people" on its own (their connections, or a link and code), and <C>euclid.people.pick({`{ title: "Assign to" }`})</C> chooses someone and tells the app only who.</P>
      <H>Invites</H>
      <P>Links work for anyone with an account. Each also comes with a short code like <C>ABCD-2345</C> that people type on their People page. Any member can invite unless the app says <C>{`"invite": "admins"`}</C>.</P>
      <P>To let people decide, fine-tune with an object: <C>{`"sharing": { "connect": "everyone", "choose": ["sharer", "joiner"] }`}</C>. The person sharing picks "everyone here" or "just me", and the person joining ticks who else to connect with.</P>
      <H>Spaces</H>
      <Code lang="ts">{`euclid.space;                                // { id, name }: the space this session is in
await euclid.spaces.list();                  // [{ id, name, people, current }]
const s = await euclid.spaces.create("Our flat");
await euclid.spaces.open(s.id);              // the app reloads there`}</Code>
      <P>Data, members, live updates and your server all stay inside the current space. In a spaces app, "Add people" can invite someone into your space, or give them the app with a space of their own.</P>
      <H>Your own rules, on the server</H>
      <P>When the presets aren't quite it, the app's server has the same building blocks {NAME} uses. People still only join through invites they accept, and everything shows on their People pages.</P>
      <Code lang="ts">{`"POST /join-code": async (req, ctx) =>
  Response.json(await ctx.invites.create({ code: true, needsApproval: true })),   // join with a code, ask to join
"POST /let-in/:id": async (req, ctx) => { await ctx.invites.approve(ctx.params.id!); return new Response(null) },
"POST /projects": async (req, ctx) => Response.json(await ctx.spaces.create("Kitchen remodel")),  // a space per project`}</Code>
      <P>Also <C>ctx.members()</C>, <C>ctx.spaces.add/remove/rename</C>, <C>ctx.people.connect(a, b)</C> and <C>ctx.people.connections(id)</C>. Your server sees all data whatever the mode, so if it hands out circles data, filter it with <C>ctx.people.connections(ctx.user.id)</C>.</P>
      <H>Try it</H>
      <Table
        head={["Example", "Shows"]}
        rows={[
          ["Ballot", "together, with its own people screen (request and accept)"],
          ["Picks", `circles, with ${NAME}'s people screen in its own words`],
          ["Pantry", "spaces: a list per household, a switcher, and the drop-in people screen"],
        ]}
      />
    </>
  );
}

function Outside() {
  return (
    <>
      <P>Apps can't reach other sites unless they say so in <C>euclid.json</C>. People see the list in the app's info.</P>
      <H>Sites without a key</H>
      <Code lang="euclid.json">{`"connects": ["nominatim.openstreetmap.org", "*.tile.openstreetmap.org"]`}</Code>
      <P>Then use <C>fetch</C> as usual.</P>
      <H>Services with a key</H>
      <P>Declare the service, then add the key on the app page. {NAME} keeps the key and adds it to each request, so it never reaches the app or anyone's phone.</P>
      <Code lang="euclid.json">{`"services": {
  "weather": {
    "url": "https://api.example.com",
    "key": { "header": "Authorization", "prefix": "Bearer " }
  }
}`}</Code>
      <Code lang="ts">{`const res = await euclid.services.fetch("weather", "/forecast?city=Boston");`}</Code>
      <H>Other apps' data</H>
      <P>An app can offer a <C>shared</C> or <C>readonly</C> collection to your other apps with <C>"exports"</C>; they read it with <C>euclid.apps.read(appId, collection)</C> after listing it in <C>"reads"</C>.</P>
      <H>Location</H>
      <Code lang="ts">{`// "device": ["location"] in euclid.json
const { latitude, longitude } = await euclid.location.get();`}</Code>
    </>
  );
}

function Native() {
  return (
    <>
      <P>On iPhone these are the real system features; on the web {NAME} does the closest thing.</P>
      <H>Haptics</H>
      <Code lang="ts">{`euclid.haptics.impact("light");          // something physical: tapping Done
euclid.haptics.notification("success");  // an outcome: success, warning, error
euclid.haptics.selection();              // changing a choice`}</Code>
      <P>Use them sparingly. The <A to="/docs/kit">UI kit</A>'s controls already include them.</P>
      <H>Dialogs</H>
      <Code lang="ts">{`const answer = await euclid.ui.dialog({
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
      <Code lang="ts">{`await euclid.ui.share({ text: "Join our house on Turns", url: inviteLink });`}</Code>
      <H>Links out</H>
      <Code lang="ts">{`await euclid.ui.open("https://maps.google.com/?q=Hudson+Deli");`}</Code>
      <P>Opens a website or map from a tap, in its own app if the phone has it. <C>target="_blank"</C> and <C>window.open</C> are blocked.</P>
      <H>Photos</H>
      <Code lang="ts">{`const [photo] = await euclid.photos.pick({ camera: true });   // a File, resized on iPhone`}</Code>
      <P>Call it from a tap. Storing photos is coming with file uploads; for now show them or send them to a service.</P>
      <H>The corner button</H>
      <P>On iPhone, {NAME} shows your app's icon in the top-right corner (tap for the menu, hold to switch apps). Keep it clear with <C>padding-top: max(24px, var(--euclid-capsule-height, 0px))</C>, or pad your top row with <C>var(--euclid-capsule-width, 0px)</C>. The kit's <C>Navigator</C> handles it for you.</P>
    </>
  );
}

function Cards() {
  // The library cuts a notch from each card's bottom-right corner for the app's icon (CARD_NOTCH in @euclid/contracts).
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
        <Step n={1} title="Say what data it needs, in euclid.json">
          <Code lang="euclid.json">{`"card": { "data": {
  "chores": { "collection": "chores", "orderBy": "at" },
  "today":  { "collection": "done", "where": { "date": "{date}" } }
} }`}</Code>
          <p className="text-[14px] text-muted">Up to 5 queries. <C>{"{date}"}</C> is today in the viewer's time zone and <C>{"{me}"}</C> is the viewer. The library fetches it all in one go, under the normal access rules.</p>
        </Step>
        <Step n={2} title="Draw it in src/card.tsx">
          <Code lang="src/card.tsx">{`import { CardLayout, type CardProps, type Doc } from "@euclid/card";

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
      <Code lang="ts">{`await euclid.reminders.set({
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
          <>When the app marks it done itself, call <C>{"euclid.reminders.markDone(\"dishes\")"}</C> to stop today's repeats. <C>remove</C> deletes the reminder.</>,
          <>On the web these calls do nothing; <C>euclid.reminders.supported</C> is false there.</>,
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
          ["Phone preview build", "8 MB"],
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
          [<C>unknown_collection</C>, <>Add the collection to <C>"collections"</C> in <C>euclid.json</C> and save a new version.</>],
          [<>A site is blocked</>, <>Add its hostname to <C>"connects"</C>. For APIs with a key, use <C>"services"</C> instead.</>],
          [<C>missing_key</C>, <>The app uses a service whose key isn't set: add it on the app page under Connections.</>],
          [<C>no_server</C>, <>This version has no <C>server/index.ts</C>, or you're in the editor's live preview, which doesn't run servers yet. Save a draft and try it.</>],
          [<>The server answers 500</>, <>Your server code threw an error. The response's <C>x-euclid-error</C> header has the message; check what the handler does with that input.</>],
          [<C>server_failed</C>, <>The server ran past its limits (about 50 ms of computing, 20 outside calls) or couldn't load. Do less per request, or split the work.</>],
          [<>"This app didn't start"</>, <>Keep <C>import "@euclid/sdk"</C> in <C>src/main.tsx</C>. Otherwise it's a bug in that version: go back to the previous one from the app page.</>],
          [<>A build error</>, <>The message has the file and line. Only the allowed imports work (<A to="/docs/files">An app's files</A>).</>],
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
        <C>@euclid/ui</C> has the pieces that make an app feel native on iPhone: real gestures and springs, haptics on the phone, and light and dark built in. Everything here is running; try it. Import what you need:
      </P>
      <Code lang="tsx">{`import {
  Screen, Scroll, Navigator, useNavigator, Sheet, SwipeRow, TabBar,
  Segmented, Toggle, Stepper, ToastProvider, useToast, PullToRefresh,
} from "@euclid/ui";`}</Code>
      <P>Theme it from your CSS: <C>--euclid-accent</C> (buttons, selection), <C>--euclid-screen</C> and <C>--euclid-sheet</C> (backgrounds), <C>--euclid-row</C>, <C>--euclid-switch</C> and <C>--euclid-thumb</C>.</P>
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
