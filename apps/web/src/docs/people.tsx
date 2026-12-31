// Docs: Sharing and people (docs/people.md). Three people, You, Joe and Eva, all the way down; every picture
// shows what's on each person's phone.
import { Check, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { NAME } from "../brand";
import { C, Code, H, List, P, Table } from "./parts";

type Who = "you" | "joe" | "eva";
const TRIO: Who[] = ["you", "joe", "eva"];
const PERSON: Record<Who, { name: string; color: string }> = {
  you: { name: "You", color: "#c2410c" },
  joe: { name: "Joe", color: "#0f766e" },
  eva: { name: "Eva", color: "#6d28d9" },
};
type Item = { by: Who; text: string; reply?: boolean };
/** A label under the phones, tying people together. `from`/`to` are thirds of the row, 0 to 3. */
type Tie = { from: number; to: number; text: string };

// --- Pieces ---

function Panel({ children }: { children: ReactNode }) {
  return <div className="my-5 rounded-[20px] bg-surface p-4 ring-1 ring-line sm:p-5">{children}</div>;
}

function Tabs<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o.id} aria-pressed={o.id === value} onClick={() => onChange(o.id)} className={`h-9 rounded-full px-3.5 text-[14px] font-semibold transition ${o.id === value ? "bg-ink text-surface" : "bg-tile ring-1 ring-line hover:ring-ink/40"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Dot({ who }: { who: Who }) {
  return (
    <span aria-hidden className="grid size-[18px] shrink-0 place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: PERSON[who].color }}>
      {PERSON[who].name[0]}
    </span>
  );
}

function Phone({ who, children }: { who: Who; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-center text-[13.5px] font-bold" style={{ color: `color-mix(in srgb, ${PERSON[who].color} 75%, var(--ink))` }}>{who === "you" ? "Your phone" : `${PERSON[who].name}'s phone`}</p>
      <div className="min-h-[172px] space-y-1.5 rounded-[20px] border-[3px] border-ink/80 bg-tile p-1.5 pt-3 sm:p-2.5 sm:pt-4">{children}</div>
    </div>
  );
}

function Row({ item }: { item: Item }) {
  return (
    <div className={`flex items-start gap-1.5 rounded-[10px] bg-surface px-1.5 py-1.5 text-[12.5px] leading-[18px] ${item.reply ? "ml-3 sm:ml-5" : ""}`}>
      <Dot who={item.by} />
      <span className="min-w-0 break-words"><span className="sr-only">{PERSON[item.by].name}: </span>{item.text}</span>
    </div>
  );
}

function Phones({ show, ties = [] }: { show: Record<Who, Item[]>; ties?: Tie[] }) {
  return (
    <div className="mt-5">
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {TRIO.map((w) => (
          <Phone key={w} who={w}>
            {show[w].length ? show[w].map((i) => <Row key={i.by + i.text} item={i} />) : <p className="px-1 pt-10 text-center text-[12.5px] text-muted">Nothing here</p>}
          </Phone>
        ))}
      </div>
      <div className="relative mt-3 h-8">
        {ties.map((t) => (
          <span key={t.text + t.from} className="absolute grid h-7 place-items-center rounded-b-[12px] border-2 border-t-0 border-brand px-1 text-[12px] leading-none font-semibold sm:text-[12.5px]" style={{ color: "color-mix(in srgb, var(--brand) 60%, var(--ink))", left: `calc(${(t.from / 3) * 100}% + 4px)`, width: `calc(${((t.to - t.from) / 3) * 100}% - 8px)` }}>
            {t.text}
          </span>
        ))}
      </div>
    </div>
  );
}

const Says = ({ children }: { children: ReactNode }) => <p aria-live="polite" className="mt-3 text-[15px] leading-[1.55]">{children}</p>;

// --- The people screen: ready-made, reworded, or the app's own. The first two match the shell's (people-sheet.tsx) ---

type Status = "connected" | "incoming" | "none" | "requested";
type Friend = { id: string; name: string; color: string };
const FRIENDS: Friend[] = [
  { id: "eva", name: "Eva", color: PERSON.eva.color },
  { id: "joe", name: "Joe", color: PERSON.joe.color },
  { id: "max", name: "Max", color: "#1d4ed8" },
];
const START: Record<string, Status> = { eva: "incoming", joe: "connected", max: "none" };
const SNAPS = "#be185d"; // the example app's color
type Level = "ready" | "words" | "own";

const LEVELS: { id: Level; label: string; say: string; code: string }[] = [
  { id: "ready", label: "Use ours", say: "Opens a screen in your app's color with the people in the app, requests, a Share button for each person, and a button to add people.", code: `<button onClick={() => lineform.people.open()}>People</button>` },
  { id: "words", label: "Use ours, in your words", say: "The same screen, with your own title and message.", code: `lineform.people.open({
  title: "Your circle",
  message: "Only your circle sees your photos.",
});` },
  { id: "own", label: "Make your own", say: "Draw the screen yourself. useMembers() gives you the people, and the lineform.people calls send and answer requests.", code: `const people = useMembers() ?? [];   // live: [{ id, name, isYou, connection }]

{people.filter((p) => !p.isYou).map((p) => (
  <Bubble key={p.id} name={p.name}>
    {p.connection === "none" && <button onClick={() => lineform.people.request(p.id)}>Say hi</button>}
    {p.connection === "requested" && "Waiting"}
    {p.connection === "incoming" && <button onClick={() => lineform.people.accept(p.id)}>Let in</button>}
    {p.connection === "connected" && <button onClick={() => lineform.people.disconnect(p.id)}>Leave the crew</button>}
  </Bubble>
))}` },
];

function Avatar({ f, size }: { f: Friend; size: number }) {
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-bold text-white" style={{ background: f.color, width: size, height: size, fontSize: size * 0.4 }}>{f.name[0]}</span>;
}

type ScreenProps = { status: Record<string, Status>; set: (id: string, s: Status) => void };

function OurScreen({ status, set, title, message }: ScreenProps & { title: string; message?: string }) {
  const fill = "h-8 rounded-lg px-3 text-[13px] font-semibold text-white";
  const asking = FRIENDS.filter((f) => status[f.id] === "incoming");
  const row = (f: Friend, end: ReactNode) => (
    <div key={f.id} className="flex items-center gap-3 px-1 py-1.5">
      <Avatar f={f} size={34} />
      <span className="flex-1 font-semibold">{f.name}</span>
      {end}
    </div>
  );
  const head = "px-1 pt-2 text-[12px] font-semibold text-muted";
  return (
    <div className="rounded-[22px] bg-menu p-4 shadow-xl ring-1 ring-line">
      <p className="text-[18px] font-extrabold tracking-tight">{title}</p>
      {message && <p className="mt-0.5 text-[13.5px] leading-snug text-muted">{message}</p>}
      {asking.length > 0 && <p className={head}>Asking to share with you</p>}
      {asking.map((f) => row(f, <>
        <button onClick={() => set(f.id, "connected")} className={fill} style={{ background: SNAPS }}>Share</button>
        <button onClick={() => set(f.id, "none")} className="h-8 text-[13px] font-semibold text-muted">Decline</button>
      </>))}
      <p className={head}>In Snaps</p>
      {FRIENDS.filter((f) => status[f.id] !== "incoming").map((f) => row(f,
        status[f.id] === "connected" ? <button aria-label={`Stop sharing with ${f.name}`} onClick={() => set(f.id, "none")} className="flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink"><Check className="size-3.5" /> Sharing</button>
        : status[f.id] === "requested" ? <span className="text-[13px] font-semibold text-muted">Asked</span>
        : <button onClick={() => set(f.id, "requested")} className={fill} style={{ background: SNAPS }}>Share</button>,
      ))}
      <p className="mt-2 flex h-10 items-center justify-center gap-2 rounded-xl text-[14px] font-semibold text-white" style={{ background: SNAPS }}><UserPlus className="size-4" /> Add people</p>
    </div>
  );
}

function OwnScreen({ status, set }: ScreenProps) {
  return (
    <div className="rounded-[22px] bg-[#2a0f1e] px-4 py-5 text-center text-white shadow-xl">
      <p className="font-serif text-[24px] italic">the lake crew</p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {FRIENDS.map((f) => {
          const s = status[f.id];
          return (
            <div key={f.id} className="flex flex-col items-center gap-1.5">
              <span className={`rounded-full p-1 ${s === "connected" ? "bg-[#fda4c4]" : "bg-white/15"}`}><Avatar f={f} size={58} /></span>
              <span className="text-[14px] font-semibold">{f.name}</span>
              {s === "requested" ? (
                <span className="grid h-8 place-items-center text-[13px] text-white/70">Waiting</span>
              ) : s === "connected" ? (
                <button onClick={() => set(f.id, "none")} className="h-8 text-[12.5px] text-white/70 hover:text-white">Leave the crew</button>
              ) : (
                <button onClick={() => set(f.id, s === "incoming" ? "connected" : "requested")} className="h-8 rounded-full bg-white px-3 text-[13px] font-bold text-[#2a0f1e]">{s === "incoming" ? "Let in" : "Say hi"}</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Screens() {
  const [level, setLevel] = useState<Level>("ready");
  const [status, setStatus] = useState(START);
  const l = LEVELS.find((x) => x.id === level)!;
  const props = { status, set: (id: string, s: Status) => setStatus({ ...status, [id]: s }) };
  return (
    <Panel>
      <Tabs label="People screen" options={LEVELS} value={level} onChange={(v) => (setLevel(v), setStatus(START))} />
      <Says>{l.say}</Says>
      <div className="mx-auto my-5 max-w-[340px]">
        {level === "own" ? <OwnScreen {...props} /> : <OurScreen {...props} title={level === "words" ? "Your circle" : "People in Snaps"} message={level === "words" ? "Only your circle sees your photos." : undefined} />}
      </div>
      <Code lang="tsx">{l.code}</Code>
    </Panel>
  );
}

// --- The four kinds of app ---

type Kind = "personal" | "everyone" | "groups" | "connections";
const both = (a: Item, b: Item) => [a, b];
const J: Record<Who, Item> = { you: { by: "you", text: "Slept well" }, joe: { by: "joe", text: "Long run" }, eva: { by: "eva", text: "New job!" } };
const POLL: Record<Who, Item> = { you: { by: "you", text: "Pizza or tacos?" }, joe: { by: "joe", text: "Beach day?" }, eva: { by: "eva", text: "Best movie?" } };
const CHORE: Record<Who, Item> = { you: { by: "you", text: "Dishes" }, joe: { by: "joe", text: "Trash" }, eva: { by: "eva", text: "Feed the cat" } };
const PHOTO: Record<Who, Item> = { you: { by: "you", text: "Lake day" }, joe: { by: "joe", text: "My new bike" }, eva: { by: "eva", text: "Sunset" } };

const KINDS: { id: Kind; label: string; what: string; share: string; code: string; show: Record<Who, Item[]>; ties: Tie[] }[] = [
  {
    id: "personal",
    label: "Personal",
    what: "A journal. Everyone has the same app, and each person sees only their own things.",
    share: "They get their own empty copy.",
    code: `"collections": { "entries": { "access": "private" } }`,
    show: { you: [J.you], joe: [J.joe], eva: [J.eva] },
    ties: [],
  },
  {
    id: "everyone",
    label: "Everyone",
    what: "A voting app, or a feed for five friends. Everyone who has the app sees everything shared in it.",
    share: "They're in, and see what everyone else sees.",
    code: `"sharing": "everyone",\n"collections": { "polls": { "access": "shared" } }`,
    show: { you: [POLL.you, POLL.joe, POLL.eva], joe: [POLL.you, POLL.joe, POLL.eva], eva: [POLL.you, POLL.joe, POLL.eva] },
    ties: [{ from: 0, to: 3, text: "Everyone with the app" }],
  },
  {
    id: "groups",
    label: "Groups",
    what: "A roommate app. You and Joe live together. Eva uses the same app with her own roommates.",
    share: `You choose: "join my group" (Joe) or "start your own" (Eva).`,
    code: `"sharing": "groups",\n"collections": { "chores": { "access": "shared" } }`,
    show: { you: both(CHORE.you, CHORE.joe), joe: both(CHORE.you, CHORE.joe), eva: [CHORE.eva] },
    ties: [{ from: 0, to: 2, text: "Your flat" }, { from: 2, to: 3, text: "Eva's flat" }],
  },
  {
    id: "connections",
    label: "Connections",
    what: "A photo app where people choose who they share with. You're connected with Joe, and Joe with Eva. You and Eva aren't connected, so you don't see each other's photos.",
    share: "You're connected with them, unless either of you turns that off.",
    code: `"sharing": "connections",\n"collections": { "photos": { "access": "shared" } }`,
    show: { you: both(PHOTO.you, PHOTO.joe), joe: [PHOTO.you, PHOTO.joe, PHOTO.eva], eva: both(PHOTO.joe, PHOTO.eva) },
    ties: [{ from: 0.5, to: 1.5, text: "Connected" }, { from: 1.5, to: 2.5, text: "Connected" }],
  },
];

function Kinds() {
  const [id, setId] = useState<Kind>("groups");
  const k = KINDS.find((x) => x.id === id)!;
  return (
    <Panel>
      <Tabs label="Kind of app" options={KINDS} value={id} onChange={setId} />
      <Says>{k.what}</Says>
      <Phones show={k.show} ties={k.ties} />
      <p className="mt-2 text-[15px]"><b>When you share the app:</b> {k.share}</p>
      <Code lang="lineform.json">{k.code}</Code>
    </Panel>
  );
}

// --- Getting connected ---

const STEPS: { say: string; pairs: [Who, Who][] }[] = [
  { say: "You made a photo app. Nobody else has it yet.", pairs: [] },
  { say: "You share it with Joe and leave “Share with each other” on. You see each other's photos.", pairs: [["you", "joe"]] },
  { say: "Joe shares it with Eva. They're connected. You and Eva aren't.", pairs: [["you", "joe"], ["joe", "eva"]] },
  { say: "You see Eva's comment on Joe's photo and ask to share. She accepts, and now you see each other's photos too.", pairs: [["you", "joe"], ["joe", "eva"], ["you", "eva"]] },
];

function Connecting() {
  const [step, setStep] = useState(0);
  const { say, pairs } = STEPS[step]!;
  const linked = (a: Who, b: Who) => a === b || pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const has = (w: Who) => step >= TRIO.indexOf(w);
  const feed = (w: Who) => (has(w) ? TRIO.filter((o) => has(o) && linked(w, o)).map((o) => PHOTO[o]) : []);
  const ties: Tie[] = step === 3 ? [{ from: 0, to: 3, text: "All connected with each other" }] : [...(step >= 1 ? [{ from: 0.5, to: 1.5, text: "Connected" }] : []), ...(step >= 2 ? [{ from: 1.5, to: 2.5, text: "Connected" }] : [])];
  return (
    <Panel>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13.5px] font-semibold text-muted">Step {step + 1} of {STEPS.length}</p>
        <div className="flex gap-1.5">
          <button onClick={() => setStep(step - 1)} disabled={step === 0} className="h-9 rounded-full bg-tile px-4 text-[14px] font-semibold ring-1 ring-line disabled:opacity-40">Back</button>
          <button onClick={() => setStep(step + 1)} disabled={step === STEPS.length - 1} className="h-9 rounded-full bg-ink px-4 text-[14px] font-semibold text-surface disabled:opacity-40">Next</button>
        </div>
      </div>
      <div className="min-h-[60px]"><Says>{say}</Says></div>
      <Phones show={{ you: feed("you"), joe: feed("joe"), eva: feed("eva") }} ties={ties} />
    </Panel>
  );
}

// --- Comments and messages ---

const BIKE = PHOTO.joe;
const COMMENT: Item = { by: "eva", text: "Jealous!", reply: true };
const DM: Item[] = [{ by: "you", text: "Lake trip?" }, { by: "joe", text: "I'll drive", reply: true }];
const TALK = [
  {
    id: "comment",
    label: "A comment",
    say: "Eva comments on Joe's photo. You can see the photo, so you see her comment, even though you and Eva aren't connected.",
    show: { you: [BIKE, COMMENT], joe: [BIKE, COMMENT], eva: [BIKE, COMMENT] },
    code: `"photos":   { "access": "shared" },\n"comments": { "on": "photos" }      // whoever sees the photo sees its comments`,
  },
  {
    id: "message",
    label: "A message",
    say: "You start a chat with Joe. Eva is connected with Joe, but the chat wasn't sent to her, so she sees nothing.",
    show: { you: DM, joe: DM, eva: [] },
    code: `"chats":    { "access": "sent" },   // only the people it's sent to\n"messages": { "on": "chats" }       // whoever sees the chat sees its messages`,
  },
] as const;

function Talking() {
  const [id, setId] = useState<"comment" | "message">("comment");
  const t = TALK.find((x) => x.id === id)!;
  return (
    <Panel>
      <Tabs label="Example" options={TALK} value={id} onChange={setId} />
      <Says>{t.say}</Says>
      <Phones show={{ you: [...t.show.you], joe: [...t.show.joe], eva: [...t.show.eva] }} ties={[{ from: 0.5, to: 1.5, text: "Connected" }, { from: 1.5, to: 2.5, text: "Connected" }]} />
      <Code lang="lineform.json">{t.code}</Code>
    </Panel>
  );
}

// --- Whole apps ---

const APPS = [
  {
    id: "turns",
    label: "Roommates",
    json: `{
  "name": "Turns",
  "sharing": "groups",
  "collections": {
    "chores": { "access": "shared", "edit": "anyone" },
    "notes":  { "access": "private" }
  }
}`,
    code: `const { data: chores } = useQuery("chores");      // this group's chores, live

await lineform.data.insert("chores", { name: "Dishes", done: false });
await lineform.data.update("chores", chore.id, { done: true });   // anyone's chore
await lineform.people.invite();                     // the share screen`,
  },
  {
    id: "snaps",
    label: "Mini Instagram",
    json: `{
  "name": "Snaps",
  "sharing": "connections",
  "collections": {
    "photos":   { "access": "shared" },
    "comments": { "on": "photos" },
    "likes":    { "on": "photos" }
  }
}`,
    code: `const { data: feed } = useQuery("photos");        // yours and your connections'
const { data: comments } = useQuery("comments", { where: { on: photo.id } });

await lineform.data.insert("photos", { caption: "Lake day" });
await lineform.data.insert("comments", { text: "Jealous!" }, { on: photo.id });
await lineform.people.open();                       // who you share with, requests, add people`,
  },
  {
    id: "chat",
    label: "Messaging",
    json: `{
  "name": "Chatter",
  "sharing": "connections",
  "collections": {
    "chats":    { "access": "sent" },
    "messages": { "on": "chats" }
  }
}`,
    code: `const people = await lineform.people.pick({ title: "New chat" });   // one person or ten
const chat = await lineform.data.insert("chats", { title: "Lake trip" }, { to: people.map((p) => p.id) });

await lineform.data.insert("messages", { text: "Who's driving?" }, { on: chat.id });`,
  },
  {
    id: "ballot",
    label: "Voting",
    json: `{
  "name": "Ballot",
  "sharing": "everyone",
  "collections": {
    "polls": { "access": "shared" },
    "votes": { "on": "polls" }
  }
}`,
    code: `const { data: polls } = useQuery("polls");        // everyone's
const { data: votes } = useQuery("votes", { where: { on: poll.id } });

await lineform.data.insert("polls", { question: "Pizza or tacos?" });
await lineform.data.insert("votes", { choice: "tacos" }, { on: poll.id });`,
  },
] as const;

function Apps() {
  const [id, setId] = useState<(typeof APPS)[number]["id"]>("turns");
  const app = APPS.find((a) => a.id === id)!;
  return (
    <>
      <Tabs label="App" options={APPS} value={id} onChange={setId} />
      <Code lang="lineform.json">{app.json}</Code>
      <Code lang="tsx">{app.code}</Code>
    </>
  );
}

// --- The page ---

export function People() {
  return (
    <>
      <P>{NAME} keeps track of the people in your app: who has it, who's connected with whom, and who's in which group. Your app can read that and change it, so you don't have to store it yourself.</P>
      <P>All of it is optional. Use as much as fits your app:</P>
      <Table
        head={["Use", "You get", "You write"]}
        rows={[
          [<b>Connections and sharing</b>, "Connections or groups, and data shared by them", "a setting"],
          [<b>Just the connections</b>, "The list of who's connected", "your own rules for what they see"],
          [<b>Just the accounts</b>, "Who's signed in, with their name and ID", "your own system: followers, private accounts, roles, anything"],
        ]}
      />
      <P>The next sections cover the first. <b>Your own system</b>, further down, covers the other two.</P>
      <P>Some apps the settings cover:</P>
      <Table
        head={["App", "Setting", "What's handled"]}
        rows={[
          ["Roommate chores", <C>"groups"</C>, "Each household has its own members and data. People join one or start their own."],
          ["Photos for people you choose", <C>"connections"</C>, "Asking and accepting, and a feed of only the people you share with."],
          ["Group chat", <C>"connections"</C>, "Choosing who to message, and keeping a chat to the people in it."],
          ["Polls", <C>"everyone"</C>, "Everyone with the app sees every poll, and can change only their own."],
        ]}
      />

      <H>A people screen for your app</H>
      <P>This is where people find each other, answer requests and add people. Use {NAME}'s or make your own. The buttons in the examples work.</P>
      <Screens />
      <P>All three use the same connections, so you can switch later. {NAME} also has a screen for choosing people (<C>lineform.people.pick</C>) and one for inviting them (<C>lineform.people.invite</C>).</P>

      <H>Choose who shares with whom</H>
      <P>Mark your data private or shared, then pick who "shared" means. Here's what each choice looks like on three people's phones:</P>
      <Kinds />
      <P>People can change only what they added. For something like a chore list, add <C>"edit": "anyone"</C> so roommates can tick off each other's chores.</P>

      <H>How people get connected</H>
      <P>In a connections app, sharing the app connects two people, and people can ask someone they come across in it.</P>
      <P>"Connected" is the word in your code. People using your app see <b>Share</b>, <b>Sharing with Sam</b> and <b>Stop sharing</b> on {NAME}'s screens. Their friends on {NAME} are separate: being friends shows nobody their data, and your app isn't told who they are.</P>
      <Connecting />
      <P>People can also connect in person with a link or QR code, and your app's server can introduce two people, like a match in a game. Connections count only in your app, and either person can end one at any time.</P>

      <P>When your server introduces two people, {NAME} tells them both, and either can undo it.</P>
      <P>There's no list of strangers to look through. In a connections app, people see only their connections, whoever asks them, and whoever is behind something they can already see. To show more, set <C>findPeople</C>:</P>
      <Table
        head={["findPeople", "Who else people see"]}
        rows={[
          ["Leave it out", "Nobody"],
          [<C>"suggestions"</C>, "People their connections are connected with, and how many they have in common"],
          [<C>"everyone"</C>, "Everyone in the app"],
        ]}
      />

      <H>Names and pictures</H>
      <P>The first time someone opens an app another person made, {NAME} asks whether to share their name and picture with it. If they say no, <C>lineform.user.displayName</C> is null, and they're “Someone” in <C>lineform.members()</C> and on your server. They can change it in the app's menu. Apps never get email addresses.</P>

      <H>Blocking and reporting</H>
      <P>Both are in every app already, in {NAME}'s people screen. To put a Report button on a post, open the same screen from your app:</P>
      <Code lang="src/App.tsx">{`await lineform.people.report(post.ownerId, { collection: "posts", id: post.id });`}</Code>
      <List
        items={[
          <><b>Blocking</b> covers all of {NAME}. Neither person sees what the other shares, or can find, ask or message them. Your queries leave it out for you, and the blocked person isn't told.</>,
          <><b>Groups are different.</b> What a group shares stays visible to everyone in it, so a chore list doesn't get holes. Someone who wants out leaves the group.</>,
          <><b>Reports</b> go to you and your app's admins, on your Requests page, with a copy of the item. You can remove the item, remove the person or dismiss it. You aren't told who sent it.</>,
          <><b>{NAME} sees every report too.</b> One about you or your admins goes only to {NAME}, and so does one about the app itself, from its menu.</>,
        ]}
      />
      <P>If your server uses its own rules, <C>ctx.people.blocked(id)</C> lists the people to keep apart from someone. <C>ctx.data.as(id)</C> already does it.</P>

      <H>Comments and messages</H>
      <P>Comments reach whoever can see the post. Messages reach only the people they're sent to.</P>
      <Talking />

      <H>Your own system</H>
      <P>The settings are a shortcut, not a limit. If your app needs different rules, keep the data <C>private</C> and let your app's server decide who gets what. With <C>{'"serverReads": true'}</C> on the collection the server can read all of it (people are told before they join), and it always knows who's asking.</P>
      <P>For example, here are public and private accounts, like Instagram's. Everyone sees photos from public accounts. Private accounts choose who can follow them.</P>
      <Code lang="lineform.json">{`"collections": {
  "photos":    { "access": "private" },
  "accounts":  { "access": "private" },   // { public: true } if yours is public
  "followers": { "access": "private" }    // { personId }: someone you've accepted
}`}</Code>
      <Code lang="server/index.ts">{`import { route, type Server } from "@lineform/server";

export default {
  requests: route({
    "GET /feed": async (_request, ctx) => {
      const me = ctx.user!.id;
      const open = await ctx.data.query("accounts", { where: { public: true }, limit: 24 });
      const accepted = await ctx.data.query("followers", { where: { personId: me }, limit: 25 });

      const visible = [me, ...open.items.map((a) => a.ownerId), ...accepted.items.map((f) => f.ownerId)];
      return Response.json(await ctx.data.query("photos", { where: { ownerId: { in: visible } } }));
    },
  }),
} satisfies Server;`}</Code>
      <Code lang="your app">{`const feed = await (await lineform.server.fetch("/feed")).json();
await lineform.data.insert("followers", { personId: sam.id });   // accept Sam`}</Code>
      <P>Accepting someone is a document that <i>you</i> own, so nobody can accept themselves. This short version covers up to 49 accounts; a bigger app would load the feed in parts.</P>
      <P>To use {NAME}'s connections with your own rules, ask for them on the server:</P>
      <Code lang="ts">{`const connected = await ctx.people.connections(ctx.user!.id);   // their ids
await ctx.people.connect(a, b);                              // connect two people in the app`}</Code>

      <H>Settings and calls for four apps</H>
      <P>{NAME} sends each person only what they're allowed to see, so there's nothing to filter or check.</P>
      <Apps />

      <H>Reference: collections</H>
      <P>Each collection has either <C>access</C> or <C>on</C>.</P>
      <Table
        head={["Setting", "Who sees it", "Who can change it"]}
        rows={[
          [<C>"access": "private"</C>, "whoever added it", "whoever added it"],
          [<C>"access": "shared"</C>, "everyone, the group, or connections of whoever added it", "whoever added it. Outside connections apps, the person in charge can too"],
          [<C>"access": "sent"</C>, "whoever added it, and the people it's sent to", "whoever added it"],
          [<C>"on": "photos"</C>, "whoever sees the photo", "whoever added it. The photo's owner can delete it"],
          [<C>"access": "readonly"</C>, "everyone, or the group", "only the person in charge, who is also the only one who can add"],
          [<C>"access": "collect"</C>, "whoever added it, and the person in charge", "the same people"],
        ]}
      />
      <P><b>The person in charge</b> is the app's owner or an admin. In a groups app, it's the owner or an admin of that group. So a coach's schedule that the team only reads is a groups app with a <C>readonly</C> collection.</P>
      <P>Add <C>"edit": "anyone"</C> to <C>shared</C>, <C>sent</C> or <C>on</C> collections to let anyone who sees an item change it.</P>

      <H>Reference: people</H>
      <P>All the calls behind the people screens.</P>
      <Code lang="tsx">{`await lineform.people.open();                             // the ready-made screen
await lineform.people.open({ title: "Your circle" });     // in your words

const members = useMembers();        // [{ id, name, isYou, connection }]
await lineform.people.request(id);     // ask to connect
await lineform.people.accept(id);      // or decline(id)
await lineform.people.disconnect(id);

await lineform.people.invite();        // the share screen
await lineform.people.pick({ title: "Send to" });`}</Code>

      <H>Reference: groups</H>
      <P>Everyone starts with a group of their own, so the app works before they invite anyone. They can be in several and look at one at a time.</P>
      <Code lang="tsx">{`lineform.group;                        // { id, name }
await lineform.groups.list();
await lineform.groups.create("Our flat");
await lineform.groups.open(id);        // switch to it`}</Code>

      <H>Reference: your app's server</H>
      <P>Most apps don't need a server for any of this. If yours has one, it can see everyone's data, so use the person's own view when you send data back to them.</P>
      <Code lang="ts">{`await ctx.data.as(ctx.user.id).query("messages");   // only what this person may see
await ctx.data.query("votes");                      // everything, for totals and checks`}</Code>

      <H>When to write your own</H>
      <P>The settings don't cover these, but your own server code can:</P>
      <List
        items={[
          <><b>Each person or post has its own audience</b>, like public and private accounts.</>,
          <><b>Two kinds of sharing in one app</b>, like a household's chores plus a feed for the whole street.</>,
          <><b>Different rights to the same thing</b>, like Joe editing something Eva can only read.</>,
        ]}
      />
    </>
  );
}
