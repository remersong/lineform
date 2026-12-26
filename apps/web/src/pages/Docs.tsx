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
  { id: "start", title: "Getting started", body: Start },
  { id: "files", title: "An app's files", body: Files },
  { id: "data", title: "Data", body: Data },
  { id: "backend", title: "Backend", body: Backend },
  { id: "people", title: "People and sharing", body: People },
  { id: "outside", title: "Other sites and services", body: Outside },
  { id: "cards", title: "Library cards", body: Cards },
  { id: "reminders", title: "Reminders", body: Reminders },
  { id: "kit", title: "UI kit", body: Kit },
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
          <p className="px-2.5 pb-2 text-[12px] font-semibold text-muted">Docs</p>
          {PAGES.map((p) => (
            <Link key={p.id} to={`/docs/${p.id}`} className={`block rounded-[9px] px-2.5 py-1.5 text-[14px] transition ${p.id === current.id ? "bg-tile font-semibold ring-1 ring-line" : "text-ink/75 hover:text-ink"}`}>
              {p.title}
            </Link>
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
      <H>Make one with Claude</H>
      <P>Add {NAME} to Claude as a connector, then describe the app. Claude builds it, saves it as a new version and can make it live and share it.</P>
      <Code>{`${location.origin}/mcp`}</Code>
      <H>Make one on your computer</H>
      <P>
        <button onClick={newApp} className="font-semibold text-brand hover:underline">New app</button> → <b>Download the template</b>. It's a working app with data already wired up, plus a
        <C>CLAUDE.md</C> so Claude Code knows the rules. Change it, then drop the folder or zip back into New app. It becomes version 1, which {NAME} builds and you make live from the app page.
      </P>
      <P>If you use the terminal, the CLI does the same and keeps a folder in sync:</P>
      <Code lang="terminal">{`euclid create "Gym Tracker"
cd gym-tracker
euclid push        # save your changes as a new version`}</Code>
      <H>Versions</H>
      <P>Every save is a new version. New versions are drafts: try them (with test data) before making one live. If a live version breaks, go back to the previous one from the app page.</P>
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
  "name": "Gym Tracker",
  "icon": "dumbbell",
  "color": "#2563eb",
  "collections": {
    "workouts": { "access": "private" },
    "machines": { "access": "readonly" }
  }
}`}</Code>
      <P><C>icon</C> is a Lucide icon name. Design a fancier icon in the {NAME} app on iPhone: tap the app's icon in the library.</P>
      <H>Screens fit the phone</H>
      <P>Apps don't scroll as a page. Build each screen with <C>Screen</C>, and put only the long part (a feed, a history) in a <C>Scroll</C>. See the <Link to="/docs/kit" className="font-semibold text-brand">UI kit</Link>.</P>
    </>
  );
}

function Data() {
  return (
    <>
      <P>Data lives in collections of JSON documents. Declare each one in <C>euclid.json</C> with who can see it; {NAME} stores it and enforces the rule on every request.</P>
      <Table
        head={["Access", "Who reads", "Who writes", "For"]}
        rows={[
          [<C>private</C>, "each person, their own", "their own", "a workout log"],
          [<C>shared</C>, "everyone in the app", "their own; admins any", "a family list"],
          [<C>collect</C>, "their own; admins all", "their own; admins any", "a sign-up form"],
          [<C>readonly</C>, "everyone", "owners and admins", "a menu or price list"],
        ]}
      />
      <H>Read and write</H>
      <P>Keep it in <C>src/data.ts</C>, like the template: types, hooks to read, functions to write. Screens just call them.</P>
      <Code lang="src/data.ts">{`import { euclid } from "@euclid/sdk";
import { useQuery } from "@euclid/sdk/react";

export type Workout = { machine: string; weight: number; reps: number };

export const useWorkouts = () =>
  useQuery<Workout>("workouts", { orderBy: "-createdAt", limit: 50 });

export const logWorkout = (w: Workout) => euclid.data.insert("workouts", w);
export const fixReps = (id: string, reps: number) => euclid.data.update("workouts", id, { reps });
export const deleteWorkout = (id: string) => euclid.data.remove("workouts", id);`}</Code>
      <P><C>useQuery</C> is live: it updates when the collection changes on anyone's device, without refreshing. Every document comes back with <C>id</C>, <C>ownerId</C>, <C>createdAt</C> and <C>updatedAt</C>.</P>
      <H>Live updates</H>
      <P>For data you read another way, like through your app's server, refetch when collections change anywhere:</P>
      <Code lang="tsx">{`import { useLive } from "@euclid/sdk/react";

useLive(["polls", "votes"], refresh);`}</Code>
      <P>Euclid only says which collection changed, never what's in it, so live updates follow the same access rules as everything else.</P>
      <H>Queries</H>
      <Code lang="ts">{`const page = await euclid.data.query("workouts", {
  where: { machine: "Leg Press", weight: { gte: 150 } },  // eq, ne, gt, gte, lt, lte, in
  orderBy: "-createdAt",
  limit: 50,                                              // up to 100; page.nextCursor for more
});`}</Code>
      <H>Your own ids</H>
      <P>Use <C>set</C> to create or replace a document with an id you choose, like one per day:</P>
      <Code lang="ts">{`await euclid.data.set("doses", "2026-12-25", { takenAt: new Date().toISOString() });`}</Code>
      <H>Good to know</H>
      <P>Documents are up to 64 KB and have no fixed shape: old documents keep their old fields when you change your types, so handle missing fields. Don't use <C>localStorage</C> for app data; it doesn't sync. Drafts use separate test data, so trying a version never touches real data.</P>
    </>
  );
}

function Backend() {
  return (
    <>
      <P>Put code that should run on a server in <C>server/index.ts</C>: totals or rules across everyone's data, checks before saving, work with keys. {NAME} runs it in its own sandbox, never on people's phones. The template's server counts every note, which no phone can do because notes are private.</P>
      <Code lang="server/index.ts">{`import { route, type Server } from "@euclid/server";

export default {
  requests: route({
    "GET /leaderboard": async (request, ctx) => {
      const page = await ctx.data.query("scores", { orderBy: "-points", limit: 10 });
      return Response.json(page.items);
    },
    "POST /check-in": async (request, ctx) => {
      if (!ctx.user) return new Response("Sign in", { status: 401 });
      const { gym } = await request.json();
      return Response.json(await ctx.data.insert("checkins", { gym }, { as: ctx.user.id }));
    },
  }),
} satisfies Server;`}</Code>
      <P>Call it from the app:</P>
      <Code lang="ts">{`const res = await euclid.server.fetch("/leaderboard");
const top = await res.json();`}</Code>
      <H>What the server gets</H>
      <Table
        head={["", ""]}
        rows={[
          [<C>ctx.user</C>, `who called: id, name and role, checked by ${NAME}`],
          [<C>ctx.data</C>, "get, query, count, insert, set, update, remove: every document in the app, whatever the access mode"],
          [<C>ctx.params</C>, <>the <C>:name</C> parts of the path</>],
          [<C>fetch</C>, <>sites listed in <C>connects</C>, and <C>services</C> with their keys</>],
        ]}
      />
      <H>Good to know</H>
      <P>The server acts as the app, so it can see and change everything: check <C>ctx.user</C> before doing something for someone. Pass <C>{"{ as: ctx.user.id }"}</C> when saving so the document belongs to that person. Drafts run their server against test data. Each request gets about 50 ms of computing (waiting on data doesn't count). Webhooks and scheduled jobs are coming next.</P>
    </>
  );
}

function People() {
  return (
    <>
      <P>Everyone you share an app with is in it together. Share from the app page: add someone by email, or make an invite link.</P>
      <Table
        head={["Role", "Can"]}
        rows={[
          ["Owner", "everything, including deleting the app"],
          ["Admin", "change the app, make versions live, manage people"],
          ["Member", "use it, and ask for changes"],
        ]}
      />
      <H>Who's here</H>
      <Code lang="tsx">{`import { useMembers } from "@euclid/sdk/react";

const people = useMembers();            // [{ id, name, role, isYou }]
const author = people?.find((p) => p.id === note.ownerId)?.name;`}</Code>
      <P><C>euclid.user</C> is the person using the app, and <C>euclid.app.role</C> their role. In a <C>shared</C> collection people can change only their own documents, so record replies or reactions as new documents.</P>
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
  "weather": { "url": "https://api.example.com", "key": { "header": "Authorization", "prefix": "Bearer " } }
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

function Cards() {
  return (
    <>
      <P>The card is what your app shows in the library: one useful thing at a glance, like the next dose or today's count. It's drawn in <C>src/card.tsx</C> with React and Tailwind, and nothing on it can be tapped.</P>
      <Code lang="euclid.json">{`"card": { "data": {
  "today":  { "collection": "doses", "id": "{date}" },
  "recent": { "collection": "doses", "orderBy": "-id", "limit": 14 }
} }`}</Code>
      <Code lang="src/card.tsx">{`import { CardLayout, type CardProps } from "@euclid/card";

export default function Card({ data, size }: CardProps<{ today: object | null }>) {
  return (
    <CardLayout className="bg-violet-600 text-white" footer={<p>{data.today ? "Taken" : "Due 9:00"}</p>}>
      <p className="text-5xl font-bold">{data.today ? "✓" : "9:00"}</p>
    </CardLayout>
  );
}`}</Code>
      <P>Cards come in two sizes, 350×236 and 167×196. The app's icon sits in a notch at the bottom right; <C>CardLayout</C> keeps it clear. Preview the card in the code editor's preview, next to the app.</P>
    </>
  );
}

function Reminders() {
  return (
    <>
      <P>On iPhone, apps can set daily reminders that repeat until they're done, with a button right on the lock screen. On the web these calls do nothing.</P>
      <Code lang="ts">{`await euclid.reminders.set({
  id: "daily-dose",
  title: "Venlafaxine",
  body: "Time to take 75 mg",
  firstAt: "09:00",
  repeatEveryMinutes: 30,
  doneWhen: { collection: "doses", id: "{date}" },
  action: { label: "Taken", set: { collection: "doses", id: "{date}", data: { takenAt: "{now}" } } },
});`}</Code>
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
  { id: "navigator", name: "Navigator", text: "A stack of screens: push one in from the right, drag from the left edge to go back.", code: `const nav = useNavigator();\nnav.push(<Detail id={id} />, { title: "Leg press" });` },
  { id: "sheet", name: "Sheet", text: "A bottom sheet with stops. Drag between them, flick down to close.", code: `<Sheet open={open} onClose={close} detents={[0.45, 0.9]}>\n  …\n</Sheet>` },
  { id: "swipe", name: "SwipeRow", text: "Actions behind a list row, like Mail. A full swipe runs the first.", code: `<SwipeRow actions={[{ label: "Delete", tone: "destructive", onAction: remove }]}>\n  <Row />\n</SwipeRow>` },
  { id: "tabbar", name: "TabBar", text: "Tabs on the bottom edge, above the home indicator.", code: `<TabBar value={tab} onChange={setTab}\n  tabs={[{ id: "home", label: "Home", icon: <House /> }, …]} />` },
  { id: "segmented", name: "Segmented", text: "One of a few options, with a sliding thumb.", code: `<Segmented value={range} onChange={setRange}\n  options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }]} />` },
  { id: "toggle", name: "Toggle", text: "An on/off switch.", code: `<Toggle checked={on} onChange={setOn} label="Reminders" />` },
  { id: "stepper", name: "Stepper", text: "Plus and minus for small numbers.", code: `<Stepper value={cups} onChange={setCups} min={0} max={12} />` },
  { id: "toast", name: "Toasts", text: "A short message with an optional action, like Undo.", code: `const toast = useToast();   // inside <ToastProvider>\ntoast("Note deleted", { action: { label: "Undo", onAction: undo } });` },
  { id: "pull", name: "PullToRefresh", text: "Drag down at the top to refresh.", code: `<PullToRefresh onRefresh={reload}>{list}</PullToRefresh>` },
];

function Kit() {
  return (
    <>
      <P>
        <C>@euclid/ui</C> has the pieces that make an app feel native on iPhone: real gestures and springs, haptics on the phone, and light and dark built in. Everything here is running; try it. Import what you need:
      </P>
      <Code lang="tsx">{`import { Screen, Scroll, Navigator, Sheet, SwipeRow, TabBar, Segmented, Toggle, Stepper, ToastProvider, useToast, PullToRefresh } from "@euclid/ui";`}</Code>
      <P>Color comes from <C>--euclid-accent</C>; set it in your CSS to match your app.</P>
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
