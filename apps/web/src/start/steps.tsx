// Every path's steps. One thing to do in each, what they'll see, and what to check when it isn't what they see.
import { ExternalLink, Play } from "lucide-react";
import { useState, type ReactNode } from "react";
import { plain, whoSees } from "../access";
import { NAME } from "../brand";
import { api, type Account, type Deployment } from "../api";
import { Notice } from "../components";
import { SignIn } from "../pages/Login";
import { changeMessage, claudeChatLink, claudeCodeLink, claudeConnectorLink, claudeListing, claudePluginCommand, cloudMessage, codexMessage, computerMessage, connectorMessage, IDEAS, pasteMessage, wants } from "./messages";
import { Film } from "../pages/film";
import { CopyButton, inputClass, Message, primary, secondary } from "./parts";
import { PasteAnswer } from "./PasteAnswer";
import type { PathId, Progress, Saved } from "./progress";

export type Step = {
  id: string;
  title: string;
  /** Needed the first time only, so it's kept apart from what you do for each app. */
  once?: boolean;
  body: ReactNode;
  /** What they'll see when it worked. */
  see?: string;
  /** Lineform can tell when it's done. Otherwise they say so. */
  auto?: boolean;
  isDone: boolean;
  note?: { title: string; text: string };
  help: ReactNode[];
  /** Something to say to the AI when this step is stuck. */
  ask?: string;
};

export type StepContext = { account: Account | null; onSignedIn: () => void; saved: Saved; update: (p: Partial<Saved>) => void; progress: Progress };

/** US prices, checked December 2026: claude.com/pricing and chatgpt.com/pricing. */
export const CLAUDE_PRICE = "$20 a month";

export const PATHS: { id: PathId; name: string; cost: string; /** Under the price. */ costNote?: string; needs: string; about: string; /** A way to pay less. */ tip?: string; /** Needs a computer: works on a computer's files, and can see the app it's making. */ onComputer: boolean; /** Our judgment of the apps it makes, out of 4. None for the Mac app: that depends on who writes the code. */ level?: 1 | 2 | 3 | 4; expect: string }[] = [
  { id: "codex", name: "Codex", cost: "Free to try", needs: "A computer and a ChatGPT account. The free plan has a limit on use.", about: "Start here. You connect it once, then ask for an app. It fixes what doesn't build, and you learn how this works without paying for anything.", onComputer: true, level: 3, expect: "Good results" },
  { id: "claude-code", name: "Claude Code", cost: CLAUDE_PRICE, costNote: "only while you build", needs: "A computer and Claude Pro. You pay Anthropic for it, not us, and can cancel any time.", tip: "Know someone who pays for Claude? They may be able to give you a free week.", about: "More polished apps, because it looks at the app it's making. It's what we'd use for an app you plan to keep: it takes more care over how the app looks and feels to use.", onComputer: true, level: 4, expect: "Best results" },
  { id: "mac", name: `${NAME} for Mac`, cost: "Free", costNote: "the AI is separate", needs: "A Mac, and the Claude app, the ChatGPT app or a code editor.", about: "Your app is a folder on your Mac. An AI or you change the files, and you watch the app change beside them. Best if you write code, and good if you don't.", onComputer: true, expect: "You see every change" },
  { id: "grok", name: "Grok", cost: "Paid plan", needs: "A Grok plan where it can use a computer of its own.", about: "It works on its own computer and sends you links, so this works from a phone too. New here: we haven't tried many apps with it yet.", onComputer: false, level: 2, expect: "Small apps" },
  { id: "mcp", name: "Claude chat", cost: "Free", needs: "Any Claude account.", about: `You add ${NAME} to Claude and ask in a normal chat. Good for small apps. It can't see the app, so you're the one who checks it.`, onComputer: false, level: 2, expect: "Small apps" },
  { id: "paste", name: "Copy and paste", cost: "Free", needs: "Any chatbot.", about: "You carry the code and any errors back and forth. The most work for you, and best kept to small apps.", onComputer: false, level: 1, expect: "Very small apps" },
];

/** Codex and Claude Code need a computer. An iPad says it's a Mac, but has a touch screen. */
export const onPhone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Lineform's desktop app is only for Macs. */
export const onMac = /Macintosh/.test(navigator.userAgent) && !onPhone;

const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const LinkOut = ({ href, children, main = false }: { href: string; children: ReactNode; main?: boolean }) => (
  <a href={href} target="_blank" rel="noreferrer" className={main ? primary : secondary}>
    {children} <ExternalLink className="size-4" />
  </a>
);

export function stepsFor(path: PathId, c: StepContext): Step[] {
  const { account, saved, update, progress: p } = c;
  const { app } = p;
  const existing = saved.existing ? app : null;
  const by = (id: string) => saved.done.includes(id);
  const ready = p.versions.filter((d) => d.status === "ready");
  const newest = p.versions[0];
  const idea = wants(saved.idea, saved.existing ? "" : saved.looks);
  const message = path === "mcp" ? connectorMessage(idea, existing) : path === "codex" ? codexMessage(idea, existing) : path === "grok" ? cloudMessage(idea, existing) : computerMessage(idea, existing);
  const tell = path === "mcp" ? "Claude" : path === "codex" ? "Codex" : path === "claude-code" ? "Claude" : path === "grok" ? "Grok" : path === "mac" ? "your AI" : "the chatbot";
  /** Uses Lineform through its connector, so this page does the building. */
  const connector = path === "mcp" || path === "codex";
  const Tell = tell[0]!.toUpperCase() + tell.slice(1);

  const signIn: Step = {
    id: "sign-in",
    once: true,
    title: `Sign in to ${NAME}`,
    body: account ? <p>You're signed in as {account.email}.</p> : <div className="max-w-sm"><SignIn onSignedIn={c.onSignedIn} /></div>,
    auto: true,
    isDone: !!account,
    help: ["If the Google window closed without finishing, press the button again."],
  };

  const say: Step = {
    id: "idea",
    title: existing ? `Say what you want to change in ${existing.name}` : "Say what you want",
    body: <Idea saved={saved} update={update} existing={!!existing} />,
    see: "Your words go into the message on a later step. You can change them until you send it.",
    isDone: by("idea") && !!idea,
    help: ["Two or three sentences is plenty. Say who uses it, what they add, and what they look at most.", "You can change anything later by asking."],
  };

  const helper: Step = {
    id: "helper",
    title: `Allow the ${NAME} helper, then sign in`,
    body: <p>{Tell} asks before it downloads or runs anything. Say yes to the {NAME} steps. Your browser opens so you can sign in to {NAME}: use the same account as here.</p>,
    see: "A tab that says you're signed in. You can close it.",
    auto: true,
    isDone: p.connected || !!(app && !saved.existing) || p.versions.some((d) => d.createdVia === "cli" && d.createdAt > saved.startedAt),
    note: { title: "The helper", text: `One file that ${tell} puts in your app's folder. It checks the app, shows it to you and saves it to ${NAME}.` },
    help: [
      `If ${tell} says it can't reach ${NAME}, it needs your permission to use the network. Tell it to ask you, and allow it.`,
      "If it says Node is missing, let it help you install it. Node runs the helper.",
      `If the browser didn't open, ${tell} has a link you can click.`,
    ],
    ask: `Read ${location.origin}/start.md and go on from the step where it stopped. If you need my permission for something, ask me.`,
  };

  const draft: Step = {
    id: "draft",
    title: connector ? "Come back here and keep this page open" : `Let ${tell} work`,
    body: (
      <div className="space-y-3">
        <p>
          {connector
            ? `This page builds each version ${tell} sends. If one doesn't build, ${tell} reads why and sends another.`
            : `It may ask you a question or two first. Then it writes the files, checks them and saves a draft. That takes a few minutes.`}
        </p>
        <Status progress={p} tell={Tell} startedAt={saved.existing ? saved.startedAt : null} />
      </div>
    ),
    see: connector ? "Version 1 below." : path === "grok" ? "A link to your app from Grok. Version 1 shows below too." : "A folder with your app in it opens on your computer. Then version 1 shows below.",
    auto: true,
    isDone: saved.existing ? ready.some((d) => d.createdAt > saved.startedAt) : ready.length > 0,
    note:
      connector
        ? { title: "Building", text: "Turning the files the AI wrote into an app a phone can open. It happens in your browser, so the page has to be open. It can be in another tab." }
        : path === "grok"
        ? { title: "Draft", text: "A version only you can open. Nobody else sees it until you make it live." }
        : { title: "Your app's folder", text: `It has all of your app's code, and it's yours: move it wherever you like. To change the app later, open that folder in Claude Code. What people type in the app isn't in there. That's in the app's database, which is like a sheet in Excel where each thing someone adds is a row.` },
    help: [
      `If ${tell} says it's finished and nothing shows here, it hasn't saved a draft yet. Send it the message below.`,
      ...(connector || path === "grok" ? [] : [`Can't find the folder? Ask ${tell} where it is, or to move it somewhere else.`]),
      account ? `Check that ${tell} is signed in as ${account.email}. A different account's apps don't show here.` : "Sign in on this page first.",
    ],
    ask: connector ? `Deploy what you have to ${NAME} as a draft, then use check_build and fix anything it reports.` : "Run node lineform.mjs check, fix what it says, then save a draft.",
  };

  const latest = ready[0];
  const tryIt: Step = {
    id: "try",
    title: "Try it",
    body: (
      <div className="space-y-3">
        <p>Use it like you would on your phone. Add a few things, and look for what's missing or annoying.</p>
        {latest && app && <TryButton appId={app.id} version={latest} onTried={() => update({ tried: latest.number, done: add(saved.done, "try") })} />}
      </div>
    ),
    see: "Your app, in a new tab.",
    isDone: by("try"),
    note: { title: "Drafts", text: "Only you can open a draft. What you type in it is test data, kept apart from the real thing." },
    help: ["If the app shows an error, copy it to your AI. It can usually tell what went wrong from that.", "If it's blank, tell your AI: \"The app opens to a blank page.\""],
  };

  const changed = saved.tried !== null && ready.some((d) => d.number > saved.tried!);
  const change: Step = {
    id: "change",
    title: "Ask for one change",
    body: path === "paste" ? <PasteChange c={c} /> : path === "mac" ? <p>Something small, like a word or a bigger button. Write it in the box in {NAME} for Mac and ask your AI again, or change the code. When the preview looks right, press <b>Push as new version</b>.</p> : <p>Something small, like a word or a bigger button. Or the look: say what it reminds you of, and what you'd rather it felt like. Ask {tell} in the same chat{connector ? ", with this page still open" : ""}.</p>,
    see: "A new version. The one you tried is still there, on the app's page.",
    auto: true,
    isDone: changed || by("change"),
    note: { title: "Versions", text: "Every save is kept. If a change makes the app worse, you can go back to the version before it." },
    help: [`If ${tell} says it's done and this step doesn't move on, ask it to save the change as a new draft.`],
  };

  const live: Step = {
    id: "live",
    title: "Make it live",
    body: <MakeLive progress={p} />,
    see: "Your app at its own address.",
    auto: true,
    isDone: !!app?.liveDeploymentId && (!saved.existing || ready.some((d) => d.live && d.createdAt > saved.startedAt)),
    note: { title: "Live", text: "The version everyone you share the app with gets. New changes stay drafts until you do this again." },
    help: ["You can also ask your AI to make it live. It should ask you first."],
  };

  if (path === "codex")
    return [
      signIn,
      {
        id: "get",
        once: true,
        title: "Get the ChatGPT app",
        body: <div className="space-y-3"><p>On your computer, not your phone. Codex is part of it. Sign in to it once it's open.</p><LinkOut href="https://openai.com/codex/get-started">Get the app</LinkOut></div>,
        see: "The app, open in its own window.",
        isDone: saved.setUp.includes(path) || by("get"),
        help: ["Already have it? Press Next.", "It runs on Mac and Windows.", "If you reach the free plan's limit partway, your app is safe. Wait for the limit to reset, or carry on with another AI."],
      },
      {
        id: "connect",
        once: true,
        title: `Add ${NAME} to Codex`,
        body: (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>In the ChatGPT app, open <b>Settings</b>, then <b>Plugins</b>, then the <b>MCPs</b> tab.</li>
              <li>Press <b>Add</b>, then <b>Add MCP server</b>.</li>
              <li>Name it {NAME}, set its type to <b>Streamable HTTP</b>, paste this address as its URL, and press <b>Save</b>.</li>
              <li>Press <b>Authenticate</b> next to {NAME}. If you see <b>Restart</b>, press that first. Your browser opens: use the same account as here, and press <b>Allow</b>.</li>
            </ol>
            <p className="rounded-[12px] bg-surface px-4 py-3 font-mono text-[13.5px] break-all ring-1 ring-line select-text">{location.origin}/mcp</p>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={`${location.origin}/mcp`} main>Copy the address</CopyButton>
              <a href="codex://settings" className={secondary}>Open its settings</a>
            </div>
          </div>
        ),
        see: `${NAME} in the list of servers, turned on.`,
        auto: true,
        isDone: p.connected || (!saved.existing && !!app),
        note: { title: "MCP servers", text: "Other services an AI can use. MCP is the name of the standard they follow." },
        help: [
          "Can't find it? Type MCP in the search box in Settings. Still nothing? Update the ChatGPT app, and check that it's the one for your computer.",
          "Leave the other boxes empty. It doesn't need a token or a key.",
          "Is this a work or school computer? Whoever runs it may have turned this off. Copy and paste still works.",
        ],
      },
      say,
      {
        id: "send",
        title: "Open Codex and send the message",
        body: (
          <div className="space-y-3">
            <p>This opens a new Codex chat with your message already typed. Press send there, then come back here.</p>
            <Message text={message} main={false}>
              <a href={`codex://new?prompt=${encodeURIComponent(message)}`} className={primary}>Open Codex</a>
            </Message>
            <details className="text-[14.5px]">
              <summary className="cursor-pointer font-semibold text-muted hover:text-ink">Let Codex see the app, using the terminal</summary>
              <div className="mt-2 space-y-2">
                <p>Codex can take pictures of the app and fix how it looks, and you get a folder with its code. It needs Node, and asks your permission several times while it sets up and works.</p>
                <CopyButton text={computerMessage(idea, existing)}>Copy that message</CopyButton>
              </div>
            </details>
          </div>
        ),
        see: `Codex uses ${NAME}. It shouldn't need the terminal or ask for network access.`,
        isDone: by("send"),
        note: { title: "Codex", text: "The part of ChatGPT that can work with files on your computer. Normal chats can't." },
        help: ["If nothing opens, copy the message, open the ChatGPT app on your computer, switch to Codex and paste it there. A normal ChatGPT chat can't do this, and neither can the phone app.", "If it asks for a folder, any empty one will do. Your app is kept in " + NAME + ", not in the folder."],
        ask: `Use the ${NAME} MCP server for this, not the terminal. Start with ${existing ? "get_app_source" : "create_app"}.`,
      },
      draft,
      tryIt,
      change,
      live,
    ];

  if (path === "claude-code")
    return [
      signIn,
      {
        id: "get",
        once: true,
        title: "Get the Claude app",
        body: <div className="space-y-3"><p>On your computer, not your phone. Sign in to it once it's open.</p><p>Claude Code comes with Claude Pro, {CLAUDE_PRICE} in the US. The free plan doesn't have it. You pay Anthropic, and can cancel any time.</p><LinkOut href="https://claude.com/download">Get the app</LinkOut></div>,
        see: "Claude, open in its own window.",
        isDone: saved.setUp.includes(path) || by("get"),
        help: ["Already have it? Press Next.", "Not sure yet? Make your first app with Codex for free, then bring it here. Claude Code can carry on with the same app.", "If you use Claude Code in a terminal, that works too: run it in a new, empty folder."],
      },
      say,
      {
        id: "send",
        title: "Send Claude the message",
        body: (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Press <b>Open Claude Code</b>. The message below is already written there.</li>
              <li>Choose a folder for the app: a new, empty one. Documents is a good place for it.</li>
              <li>Send the message.</li>
            </ol>
            <Message text={message} main={false}><a href={claudeCodeLink(message)} className={primary}>Open Claude Code <ExternalLink className="size-4" /></a></Message>
            <details className="text-[14.5px]">
              <summary className="cursor-pointer font-semibold text-muted hover:text-ink">I use Claude Code in a terminal</summary>
              <div className="mt-2 space-y-2">
                <p>Add our plugin once. It has the helper in it, so there's nothing to download for each app, and Claude asks you less.</p>
                <p className="rounded-[12px] bg-surface px-4 py-3 font-mono text-[13.5px] break-all ring-1 ring-line select-text">{claudePluginCommand}</p>
                <CopyButton text={claudePluginCommand}>Copy the command</CopyButton>
                <p>Then start <b>claude</b> in a new, empty folder, and type <b>/lineform:app</b> and what you want.</p>
              </div>
            </details>
          </div>
        ),
        see: "Claude reads our setup page and says what it's going to do.",
        isDone: by("send"),
        note: { title: "Claude Code", text: "The part of Claude that can work with files on your computer. Normal chats can't." },
        help: [
          "Nothing opened? Copy the message, open the Claude app, choose the Code tab and paste it there.",
          "No Code tab? It needs a paid Claude plan. The Claude chat path at the top of this page works on the free one.",
          "If Claude says it can't open our page, check that you're in the Code tab and not a normal chat.",
        ],
      },
      helper,
      draft,
      tryIt,
      change,
      live,
    ];

  if (path === "mac")
    return [
      signIn,
      {
        id: "get",
        once: true,
        title: `Get ${NAME} for Mac`,
        body: (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open <b>Terminal</b>: press Command and Space, type Terminal, and press Return.</li>
              <li>Paste this line there and press Return. {NAME} opens when it's done.</li>
              <li>Sign in with the same account as here.</li>
            </ol>
            <p className="rounded-[12px] bg-surface px-4 py-3 font-mono text-[13.5px] break-all ring-1 ring-line select-text">{macCommand}</p>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={macCommand} main>Copy the line</CopyButton>
              <a href="/download/mac" target="_blank" rel="noreferrer" className={secondary}>What does it do?</a>
            </div>
          </div>
        ),
        see: `${NAME} in its own window, with your apps on the left.`,
        isDone: saved.setUp.includes(path) || p.connected || by("get"),
        note: { title: "Why Terminal", text: "Apple hasn't checked this app yet, so macOS would block an ordinary download. This is the only time you need Terminal." },
        help: ["Already have it? Open it, and press Next.", "It needs macOS 13 or newer, and downloads about 120 MB.", "On Windows, use Codex or Claude Code instead: choose Use a different AI at the top."],
      },
      say,
      {
        id: "folder",
        title: existing ? "Put the app in a folder" : "Make the app's folder",
        body: existing ? (
          <p>In {NAME} for Mac, choose <b>{existing.name}</b> on the left and press <b>Download to this Mac</b>. Pick where its folder goes.</p>
        ) : (
          <p>In {NAME} for Mac, press <b>+</b> next to Your apps. Give the app a name, press <b>Create</b>, and pick where its folder goes. Documents is a good place.</p>
        ),
        see: existing ? "The app's page, with its versions." : "The app's page, with a list of files. It starts as a small notes app that yours replaces.",
        isDone: by("folder") || (!existing && !!app),
        note: { title: "Your app's folder", text: "All of its code, and it's yours. What people type in the app isn't in there: that's in the app's database." },
        help: ["Don't see your apps? Check the address at the bottom left. It has to be the account you use here."],
      },
      {
        id: "write",
        title: existing ? "Change it, and watch" : "Have it written, and watch",
        body: (
          <div className="space-y-4">
            <Film name="mac" size={[1600, 1000]} label={`${NAME} for Mac: the app changes in the preview as its files are saved`} className="rounded-[12px] ring-1 ring-line" />
            <div>
              <h3 className="font-bold">With Claude Code or Codex</h3>
              <ol className="mt-1 list-decimal space-y-1.5 pl-5">
                <li>Paste what you want in the box at the top of the app's page.</li>
                <li>Press <b>Ask Claude Code</b> or <b>Ask Codex</b>. It opens with your message and the folder. Press send.</li>
                <li>Put the two windows side by side. The app changes as the files do.</li>
              </ol>
              <div className="mt-3"><CopyButton text={idea} main>Copy what I want</CopyButton></div>
              <p className="mt-3 text-[14.5px] text-muted">Claude Code is in the <a href="https://claude.com/download" target="_blank" rel="noreferrer" className="font-semibold text-ink underline underline-offset-3">Claude app</a> and needs a paid plan. Codex is in the <a href="https://openai.com/codex/get-started" target="_blank" rel="noreferrer" className="font-semibold text-ink underline underline-offset-3">ChatGPT app</a> and is free to try.</p>
            </div>
            <div>
              <h3 className="font-bold">In your own editor</h3>
              <p className="mt-1">Press <b>Open in editor</b>, then <b>Live preview</b>. It's React, TypeScript and Tailwind, with nothing to install. Start with <code className="font-mono text-[0.9em]">src/App.tsx</code> for the screens and <code className="font-mono text-[0.9em]">src/data.ts</code> for the data. <code className="font-mono text-[0.9em]">CLAUDE.md</code> explains the rest.</p>
            </div>
          </div>
        ),
        see: "Your app in the preview, with test data.",
        isDone: by("write") || ready.length > 0,
        help: [
          "No Ask button? It shows for the AI apps you have on this Mac. Get one, then open this app again.",
          "If the preview shows an error, copy it to your AI.",
          "Open in editor opens VS Code if you have its code command, and the folder if not. Any editor works.",
        ],
      },
      {
        ...draft,
        title: "Save it as a version",
        body: (
          <div className="space-y-3">
            <p>In {NAME} for Mac, press <b>Push as new version</b>. That sends the folder's files to {NAME}, as a draft only you can open.</p>
            <Status progress={p} tell="Your AI" startedAt={saved.existing ? saved.startedAt : null} />
          </div>
        ),
        see: "Version 1 above.",
        note: { title: "Push", text: "Your folder and the app people use are separate. Nothing you do in the folder reaches anyone until you push it and make it live." },
        help: ["If it won't build, it says what's wrong. Copy that to your AI, and push again when it's fixed."],
        ask: undefined,
      },
      tryIt,
      change,
      live,
    ];

  if (path === "grok")
    return [
      signIn,
      say,
      {
        id: "send",
        title: "Send Grok the message",
        body: (
          <div className="space-y-3">
            <Message text={message}><LinkOut href="https://grok.com">Open Grok</LinkOut></Message>
            <details className="text-[14.5px]">
              <summary className="cursor-pointer font-semibold text-muted hover:text-ink">Use a connector instead</summary>
              <div className="mt-2 space-y-2">
                <p>If your Grok can't run commands but has connectors, open its connectors page, choose <b>New Connector</b>, then <b>Custom</b>, and paste this address. Sign in when it asks. Then start a chat with the second button's message, and keep this page open while Grok works: it builds the app.</p>
                <div className="flex flex-wrap gap-2">
                  <CopyButton text={`${location.origin}/mcp`}>Copy the address</CopyButton>
                  <CopyButton text={connectorMessage(idea, existing)}>Copy the message</CopyButton>
                  <LinkOut href="https://grok.com/connectors">Open Grok's connectors</LinkOut>
                </div>
              </div>
            </details>
          </div>
        ),
        see: "Grok reads our setup page and starts on its own computer.",
        isDone: by("send"),
        help: ["If Grok says it can't run commands or open the address, your plan may not have that. Use the connector above, or copy and paste.", "If it suggests hosting the app somewhere else, tell it you want it on " + NAME + "."],
      },
      {
        id: "helper",
        title: "Open the link Grok sends you",
        body: <p>Sign in with the same account as here, and press <b>Allow</b>. Then tell Grok: “I'm signed in.”</p>,
        see: "“You're connected”.",
        auto: true,
        isDone: p.connected || !!(app && !saved.existing),
        note: { title: "The link", text: "It lets Grok make apps in your account, without your password. You can disconnect it any time in Account." },
        help: ["The link works for 15 minutes. If it ran out, ask Grok for a new one.", "If Grok tries to sign in by itself, send it the message below."],
        ask: "Don't sign in for me. Run: node lineform.mjs login --link, then send me the link it prints.",
      },
      draft,
      tryIt,
      change,
      live,
    ];

  if (path === "mcp")
    return [
      signIn,
      {
        id: "connect",
        once: true,
        title: `Add ${NAME} to Claude`,
        body: (
          <div className="space-y-3">
            {local && <Notice>This copy of the site only runs on your computer, so Claude can't reach it. This path works on the public site.</Notice>}
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Press the button. It opens {NAME}'s page in Claude's directory.</li>
              <li>Add it there, and connect it.</li>
              <li>Sign in to {NAME} with the same account as here, and press <b>Allow</b>.</li>
            </ol>
            <LinkOut href={claudeListing} main>Open {NAME} in Claude</LinkOut>
          </div>
        ),
        see: `${NAME} in Claude's list, connected.`,
        auto: true,
        isDone: p.connected || (!saved.existing && !!app),
        note: { title: "Connectors", text: `They let a chat use another service. MCP is the name of the standard they follow. ${NAME} shows up in Claude Code too, if you use the same account there.` },
        help: [<>The page doesn't open? <a href={claudeConnectorLink} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-3">Add it by its address</a> instead: {location.origin}/mcp</>, `Already added? Press Connect next to ${NAME} in that list.`],
      },
      say,
      {
        id: "send",
        title: "Send Claude the message",
        body: <Message text={message} main={false}><LinkOut href={claudeChatLink(message)} main>Open a chat with this message</LinkOut></Message>,
        see: `Claude asks to use ${NAME}. Allow it.`,
        isDone: by("send"),
        help: [`If Claude writes an app without using ${NAME}, check that ${NAME} is turned on in the chat's list of connectors.`],
        ask: `Use the ${NAME} connector for this. Start with create_app.`,
      },
      draft,
      tryIt,
      change,
      live,
    ];

  return [
    signIn,
    say,
    {
      id: "send",
      title: "Give the message to your chatbot",
      body: <PasteSend c={c} />,
      see: "One long block of code with a copy button. A few separate blocks work too.",
      isDone: by("send"),
      help: [
        "It's a long message, because it has everything the chatbot needs to know. Most chatbots attach a long paste as a file, which is fine.",
        "If yours won't take it, download it as a file and attach that.",
      ],
    },
    {
      id: "draft",
      title: "Paste the code",
      body: <PasteAnswer app={app} onSaved={(id) => (update({ appId: id }), p.refresh())} message={existing ? saved.idea.trim().slice(0, 200) || "Changed" : "First version"} />,
      see: "It builds in a few seconds. If something's wrong, you get the next message to send.",
      auto: true,
      isDone: saved.existing ? ready.some((d) => d.createdAt > saved.startedAt) : ready.length > 0,
      note: { title: "What it made", text: "Screens, and a database: the place your app keeps what people type. It's like a sheet in Excel, where each thing someone adds is a row." },
      help: ["One block: press its copy button and paste it here.", "Several blocks: paste the first, press Build it, then do the next. The order doesn't matter, and this says which are still needed.", "If it made files to download instead, add them all with the second button.", "If it tells you to change something in the code yourself, reply: \"Make that change and send me the whole file.\""],
    },
    tryIt,
    change,
    live,
  ];
}

const macCommand = `curl -fsSL ${location.origin}/mac.sh | bash`;

export const add = (list: string[], id: string) => (list.includes(id) ? list : [...list, id]);

export function Idea({ saved, update, existing }: { saved: Saved; update: (p: Partial<Saved>) => void; existing: boolean }) {
  return (
    <div className="space-y-3">
      <textarea value={saved.idea} onChange={(e) => update({ idea: e.target.value })} rows={5} aria-label="What you want" placeholder={existing ? "Make the list show the newest first, and…" : "An app where…"} className={inputClass} />
      {!existing && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[14px]">
          <span className="text-muted">No idea yet? Use one of ours:</span>
          {IDEAS.map((i) => (
            <button key={i.name} onClick={() => update({ idea: i.text })} className="font-semibold text-brand hover:underline">{i.name}</button>
          ))}
        </div>
      )}
      {!existing && (saved.idea.trim() || saved.looks) && (
        <label className="block space-y-1.5 pt-1">
          <span className="font-semibold">How should it look?</span> <span className="text-muted">Optional, but it makes the most difference. AIs give everyone the same look unless you say.</span>
          <textarea value={saved.looks} onChange={(e) => update({ looks: e.target.value })} rows={2} placeholder="Like a list on the fridge: big handwriting, bright paper, nothing extra. I'll use it one-handed." className={inputClass} />
        </label>
      )}
    </div>
  );
}

/** The app's newest versions, as they arrive. */
function Status({ progress: p, tell, startedAt }: { progress: Progress; tell: string; startedAt: string | null }) {
  const versions = p.versions.filter((d) => !startedAt || d.createdAt > startedAt).slice(0, 4);
  const state = (d: Deployment) =>
    p.building === d.id ? "Building…" : d.status === "ready" ? "Built" : d.status === "failed" ? `Didn't build. ${tell} can read why.` : "Waiting to build";
  return (
    <div role="status" className="rounded-[12px] bg-surface px-4 py-3 text-[14px] ring-1 ring-line">
      {!p.app ? (
        <p className="text-muted">Nothing here yet. This looks again every few seconds.</p>
      ) : (
        <>
          <p className="font-semibold">{p.app.name}</p>
          {versions.length === 0 && <p className="text-muted">{tell} has made the app and is writing it.</p>}
          {versions.map((d) => (
            <p key={d.id} className="mt-1 flex gap-3"><span className="shrink-0">Version {d.number}</span><span className="min-w-0 flex-1 truncate text-muted">{d.message}</span><span className="shrink-0">{state(d)}</span></p>
          ))}
        </>
      )}
    </div>
  );
}

function TryButton({ appId, version, onTried }: { appId: string; version: Deployment; onTried: () => void }) {
  return (
    <a href={`/apps/${appId}/preview/${version.id}`} target="_blank" rel="noreferrer" onClick={onTried} className={primary}>
      <Play className="size-4" /> Try version {version.number}
    </a>
  );
}

const lower = (t: string) => t[0]!.toLowerCase() + t.slice(1);

function MakeLive({ progress: p }: { progress: Progress }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = p.versions.find((d) => d.status === "ready" && !d.live);
  if (!p.app || !draft) return <p>When there's a draft you're happy with, this makes it the version people get.</p>;
  return (
    <div className="space-y-3">
      <p>Right now only you can open it. After this you can put it on your phone and share it.</p>
      <ul className="space-y-1 text-[14.5px]">
        {Object.entries(draft.manifest?.collections ?? {}).map(([name, rule]) => (
          <li key={name}><b>Who sees {plain(name)}:</b> {lower(whoSees(rule, draft.manifest!))}</li>
        ))}
      </ul>
      <button
        disabled={busy}
        className={primary}
        onClick={async () => {
          setBusy(true);
          setError(null);
          await api.promote(p.app!.id, draft.id).catch((e: Error) => setError(e.message));
          setBusy(false);
          p.refresh();
        }}
      >
        {busy ? "Making it live…" : `Make version ${draft.number} live`}
      </button>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

/** The long first message (or, for an app that exists, its code too), made when it's asked for. */
function usePasteMessage({ saved, progress }: StepContext) {
  return async () => {
    const { files } = await api.template();
    const app = saved.existing ? progress.app : null;
    const newest = app && (await api.deployments(app.id))[0];
    return pasteMessage(wants(saved.idea, app ? "" : saved.looks), files, app && newest ? { name: app.name, files: (await api.source(newest.id)).files } : null);
  };
}

function PasteSend({ c }: { c: StepContext }) {
  const make = usePasteMessage(c);
  const [error, setError] = useState<string | null>(null);
  async function download() {
    try {
      const url = URL.createObjectURL(new Blob([await make()], { type: "text/plain" }));
      Object.assign(document.createElement("a"), { href: url, download: "lineform-message.txt" }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!c.account) return <p>Sign in first: step 1.</p>;
  return (
    <div className="space-y-3">
      <p>It has what you wrote, how {NAME} apps are built, and the format to answer in. Paste it into a new chat and send it.</p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={make} main>Copy message</CopyButton>
        <button onClick={download} className={secondary}>Download it as a file</button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

function PasteChange({ c }: { c: StepContext }) {
  const [text, setText] = useState("");
  return (
    <div className="space-y-4">
      <p>Something small: a color, a word, a bigger button. Write it here, copy the message into the same chat, then paste the answer below.</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label="The change" placeholder="Make the Done button green" className={inputClass} />
      {text.trim() && <CopyButton text={changeMessage(text.trim())} main>Copy message</CopyButton>}
      <PasteAnswer app={c.progress.app} onSaved={c.progress.refresh} message={text.trim().slice(0, 200) || "Changed"} />
    </div>
  );
}
