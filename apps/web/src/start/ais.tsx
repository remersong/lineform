// Every AI someone can use, with what it's like and how to start, each in its own row. Our judgment of the apps they make comes from
// using them (ADR-040). US prices, checked December 2026: claude.com/pricing and chatgpt.com/pricing.
import { Check, ExternalLink, Plus, Share } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { App } from "../api";
import { NAME } from "../brand";
import { Link } from "../router";
import { onPhone } from "./device";
import { claudeChatLink, claudeCodeLink, claudeConnectorLink, claudeListing, claudePluginCommand, cloudMessage, codexMessage, computerMessage, connectorMessage, toFinish } from "./messages";
import { CopyButton, Message, More, primary, secondary, under, Value } from "./parts";

export type Connected = { codex: boolean; claude: boolean };
type Id = "codex" | "claude-code" | "mcp" | "grok" | "other" | "paste";
type Ai = { id: Id; name: string; also?: string; makes: string; cost: string; on: "Computer" | "Computer or phone"; how: (c: { app: App | null; connected: Connected }) => ReactNode };

const mcp = () => `${location.origin}/mcp`;
const LinkOut = ({ href, children, main = false }: { href: string; children: ReactNode; main?: boolean }) => (
  <a href={href} target="_blank" rel="noreferrer" className={main ? primary : secondary}>
    {children} <ExternalLink aria-hidden className="size-4" />
  </a>
);
const Buttons = ({ children }: { children: ReactNode }) => <div className="mt-3.5 flex flex-wrap gap-2.5">{children}</div>;
/** What's done once is kept apart from what you do for each app, which is most of it, and short. */
const Steps = ({ once, children }: { once?: ReactNode; children: ReactNode }) => (
  <div className={`grid gap-x-14 gap-y-8 [counter-reset:step] ${once ? "@4xl:grid-cols-2" : ""}`}>
    {once && <div><p className="mb-4 text-[15px] font-semibold text-muted">Just once</p><ol className="space-y-7">{once}</ol></div>}
    <div>{once && <p className="mb-4 text-[15px] font-semibold text-muted">For each app</p>}<ol className="space-y-7">{children}</ol></div>
  </div>
);
function Step({ title, done, children }: { title: string; /** Lineform can tell it's been done. */ done?: string | false; children: ReactNode }) {
  return (
    <li className="relative pl-10 text-pretty [counter-increment:step] before:absolute before:left-0 before:text-[22px] before:leading-[1.25] before:font-bold before:text-brand before:content-[counter(step)] dark:before:text-[#8ab0ff]">
      <h4 className="text-[18px] leading-snug font-bold">{title}</h4>
      {done && <p className="mt-1 inline-flex items-center gap-1.5 text-[15px] font-semibold text-emerald-700 dark:text-emerald-400"><Check aria-hidden className="size-4" strokeWidth={3} /> {done}</p>}
      <div className="mt-1 max-w-[62ch]">{children}</div>
    </li>
  );
}
const Stuck = ({ items }: { items: ReactNode[] }) => (
  <More title="Something's not working" className="mt-6 pl-10">
    <ul className="mt-2.5 max-w-[62ch] list-disc space-y-1.5 pl-5 text-pretty">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
  </More>
);
const THEN = `${NAME} builds the app on that page, and you try it right there. Keep asking for changes until you like it, then say “make it live”.`;
const EXAMPLE = "“a list of what's in our freezer, and how old everything is”";

export const AIS: Ai[] = [
  {
    id: "codex",
    name: "Codex",
    also: "Comes with ChatGPT",
    makes: "Good apps",
    cost: "Free to try, with a limit",
    on: "Computer",
    how: ({ app, connected }) => (
      <>
        <Steps once={<>
          <Step title="Get the ChatGPT app for your computer">
            <p>Codex is part of it. Sign in with your ChatGPT account, or make one. The phone app and the website don't have it.</p>
            <Buttons><LinkOut href="https://openai.com/codex/get-started">Get the app</LinkOut></Buttons>
          </Step>
          <Step title={`Connect it to ${NAME}`} done={connected.codex && "Codex is connected"}>
            <p>In its <b>Settings</b>, open <b>Plugins</b>, then the <b>MCPs</b> tab. Press <b>Add</b>, then <b>Add MCP server</b>. Fill in these and press <b>Save</b>:</p>
            <div className="my-3 max-w-[520px] rounded-[14px] bg-surface px-4 py-1 ring-1 ring-line">
              <Value name="Name" text={NAME} />
              <Value name="Type" text="Streamable HTTP" />
              <Value name="URL" text={mcp()} />
            </div>
            <p>Then press <b>Authenticate</b> next to {NAME}. Your browser opens: sign in, and press <b>Allow</b>. If you see <b>Restart</b>, press that first.</p>
            <Buttons><a href="codex://settings" className={secondary}>Open its settings</a></Buttons>
          </Step>
        </>}>
          <Step title="Say what you want">
            <p>This opens a new chat with the start of a message. Finish it in your own words, like {EXAMPLE}, and send it.</p>
            <Buttons>
              <a href={`codex://new?prompt=${encodeURIComponent(toFinish(codexMessage(app), app))}`} className={primary}>Open Codex</a>
              <CopyButton text={toFinish(codexMessage(app), app)}>Copy the message</CopyButton>
            </Buttons>
          </Step>
          <Step title="Open the link it sends you"><p>{THEN}</p></Step>
        </Steps>
        <Stuck
          items={[
            "Can't find MCPs? Type it in the search box in Settings. Still nothing? Update the ChatGPT app, and check that it's the one for your computer.",
            "Leave the other boxes empty. It doesn't need a token or a key.",
            "If Open Codex does nothing, copy the message, open the ChatGPT app, switch to Codex and paste it there. An ordinary chat can't do this.",
            "On a work or school computer, whoever runs it may have turned this off.",
            "If you reach the free limit partway, your app is safe. Wait for it to reset, or carry on with another AI.",
            <>It shouldn't need the terminal or ask for network access. If it does, say: “Use the {NAME} MCP server for this, not the terminal.”</>,
          ]}
        />
      </>
    ),
  },
  {
    id: "claude-code",
    name: "Claude Code",
    also: "Comes with Claude Pro",
    makes: "The best apps",
    cost: "$20 a month",
    on: "Computer",
    how: ({ app }) => (
      <>
        <Steps once={
          <Step title="Get the Claude app for your computer">
            <p>Claude Code is part of it, once you have Claude Pro. That's $20 a month in the US, and you only need it while you're building.</p>
            <Buttons><LinkOut href="https://claude.com/download">Get the app</LinkOut></Buttons>
          </Step>
        }>
          <Step title="Say what you want">
            <p>This opens Claude Code with the start of a message. Choose a new, empty folder for it to work in, finish the message in your own words, like {EXAMPLE}, and send it.</p>
            <Buttons>
              <a href={claudeCodeLink(toFinish(computerMessage(app), app))} className={primary}>Open Claude Code</a>
              <CopyButton text={toFinish(computerMessage(app), app)}>Copy the message</CopyButton>
            </Buttons>
          </Step>
          <Step title="The first time, let it set itself up">
            <p>It asks before it runs things. Then a page opens where you sign in to {NAME} and press <b>Allow</b>.</p>
          </Step>
          <Step title="Open the link it sends you">
            <p>It builds the app, looks at it, and fixes what came out wrong before you see it. Keep asking for changes until you like it, then say “make it live”. The app's folder stays on your computer.</p>
          </Step>
        </Steps>
        <Stuck
          items={[
            "If nothing opens, copy the message, open the Claude app, choose the Code tab and paste it there.",
            "No Code tab? It needs a paid Claude plan. Claude chat, below, works on the free one.",
            "If Claude says it can't open our page, check that you're in the Code tab and not an ordinary chat.",
          ]}
        />
        <More title="I use Claude Code in a terminal" className="mt-3 pl-10">
          <p className="mt-2.5 max-w-[62ch] text-pretty">Add our plugin once. After that, start <b>claude</b> in a new, empty folder, and type <b>/lineform:app</b> and what you want.</p>
          <p className="my-3 w-fit max-w-full rounded-[12px] bg-surface px-4 py-3 font-mono text-[13.5px] break-all ring-1 ring-line select-text">{claudePluginCommand}</p>
          <CopyButton text={claudePluginCommand}>Copy the command</CopyButton>
        </More>
      </>
    ),
  },
  {
    id: "mcp",
    name: "Claude chat",
    also: "Claude's app or website",
    makes: "Small apps",
    cost: "Free",
    on: "Computer or phone",
    how: ({ app, connected }) => (
      <>
        <Steps once={
          <Step title={`Add ${NAME} to Claude`} done={connected.claude && "Claude is connected"}>
            <p>This opens our page in Claude's directory. Add it there and press <b>Connect</b>. Then sign in to {NAME}, and press <b>Allow</b>.</p>
            <Buttons><LinkOut href={claudeListing} main={!connected.claude}>Open {NAME} in Claude</LinkOut></Buttons>
          </Step>
        }>
          <Step title="Say what you want">
            <p>This opens a chat with the start of a message. Finish it in your own words, like {EXAMPLE}, and send it. When Claude asks to use {NAME}, allow it.</p>
            <Buttons>
              <LinkOut href={claudeChatLink(toFinish(connectorMessage(app), app))} main={connected.claude}>Open a chat</LinkOut>
              <CopyButton text={toFinish(connectorMessage(app), app)}>Copy the message</CopyButton>
            </Buttons>
          </Step>
          <Step title="Open the link it sends you"><p>{THEN} Claude can't see the app from a chat, so tell it what looks wrong.</p></Step>
        </Steps>
        <Stuck
          items={[
            <>The directory page doesn't open? <a href={claudeConnectorLink} target="_blank" rel="noreferrer" className={under}>Add it by its address</a> instead: {mcp()}</>,
            `If Claude writes an app without using ${NAME}, check that ${NAME} is turned on in that chat's connectors, and say: “Use the ${NAME} connector for this.”`,
          ]}
        />
      </>
    ),
  },
  {
    id: "grok",
    name: "Grok",
    also: "New here, so expect surprises",
    makes: "Small apps",
    cost: "A paid plan",
    on: "Computer or phone",
    how: ({ app }) => (
      <>
        <Steps>
          <Step title="Send Grok our message">
            <p>Add what you want at the end, in your own words. Grok works on a computer of its own, so there's nothing to install.</p>
            <Buttons>
              <CopyButton text={toFinish(cloudMessage(app), app)} main>Copy the message</CopyButton>
              <LinkOut href="https://grok.com">Open Grok</LinkOut>
            </Buttons>
          </Step>
          <Step title="Open the first link it sends you"><p>Sign in to {NAME} there and press <b>Allow</b>. Then tell Grok you've done it. The link works for 15 minutes.</p></Step>
          <Step title="Open the link to your app"><p>It sends one each time it saves a version. Keep asking for changes until you like it, then say “make it live”.</p></Step>
        </Steps>
        <Stuck
          items={[
            <>If it can't run commands, your plan may not have that. If it has connectors, open <a href="https://grok.com/connectors" target="_blank" rel="noreferrer" className={under}>its connectors page</a>, choose New Connector, then Custom, and paste this: {mcp()}</>,
            `If it suggests hosting the app somewhere else, tell it you want it on ${NAME}.`,
          ]}
        />
      </>
    ),
  },
  {
    id: "other",
    name: "Another coding AI",
    also: "Cursor, Copilot, Gemini CLI",
    makes: "Depends on the AI",
    cost: "What you pay now",
    on: "Computer",
    how: ({ app }) => (
      <>
        <p className="max-w-[62ch] text-pretty">If it can run commands on your computer, it should be able to use {NAME}. We've only tried the ones above ourselves. Open it in a new, empty folder and send it this, with what you want at the end:</p>
        <div className="mt-4 max-w-[640px]"><Message text={toFinish(computerMessage(app), app)} /></div>
        <p className="mt-6 max-w-[62ch] text-pretty">If it takes MCP servers, you can connect it instead, and it can make apps without running anything. Use this address, and sign in when it asks:</p>
        <div className="mt-3 max-w-[520px] rounded-[14px] bg-surface px-4 py-1 ring-1 ring-line"><Value name="URL" text={mcp()} /></div>
      </>
    ),
  },
  {
    id: "paste",
    name: "Any other chatbot",
    also: "Chats on chatgpt.com, Gemini",
    makes: "Very small apps",
    cost: "Free",
    on: "Computer or phone",
    how: ({ app }) => (
      <>
        <p className="max-w-[62ch] text-pretty">It can write an app, but it can't reach {NAME}, so you do the carrying: you give it our message, then paste what it writes into a page here, which builds it. Fine for something tiny. For anything more, Codex does all of this by itself, and it's free to try.</p>
        <Buttons><Link to={`/start/paste${app ? `?app=${app.id}` : ""}`} className={primary}>Do it this way</Link></Buttons>
      </>
    ),
  },
];
export const isAi = (id?: string) => AIS.some((a) => a.id === id);

/** On a phone, what works there comes first. */
const ORDER = onPhone ? [...AIS.filter((a) => a.on !== "Computer"), ...AIS.filter((a) => a.on === "Computer")] : AIS;
const START_HERE: Id = onPhone ? "mcp" : "codex";

const cols = "@4xl:grid @4xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.1fr)_24px] @4xl:gap-x-6";

export function Ais({ first, app, connected }: { /** The one to open and go to. */ first?: string; app: App | null; connected: Connected }) {
  const [open, setOpen] = useState<string | null>(isAi(first) ? first! : START_HERE);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (isAi(first)) list.current?.querySelector(`#${first}`)?.scrollIntoView();
  }, []); // eslint-disable-line -- only when the page opens
  const toggle = (id: Id) => {
    const next = open === id ? null : id;
    setOpen(next);
    // The address follows, so it can be shared, and coming back after signing in lands here.
    history.replaceState(null, "", `/start${next && next !== "paste" && next !== "other" ? `/${next}` : ""}${location.search}`);
  };
  return (
    <div className="mt-9">
      <div aria-hidden className={`hidden pb-2.5 text-[14px] text-muted ${cols}`}>
        <span>AI</span><span>What it makes</span><span>What it costs</span><span>What you need</span>
      </div>
      <ul ref={list} className="border-b border-line">
        {ORDER.map(({ id, name, also, makes, cost, on, how }) => {
          const isOpen = open === id;
          const away = onPhone && on === "Computer";
          return (
            <li key={id} id={id} className="scroll-mt-4 border-t border-line">
              <h3>
                <button aria-expanded={isOpen} aria-controls={`${id}-how`} onClick={() => toggle(id)} className={`group/row relative w-full py-4 pr-9 text-left focus-visible:outline-3 focus-visible:-outline-offset-2 focus-visible:outline-brand @4xl:items-center @4xl:pr-0 ${cols}`}>
                  <span className="block">
                    <span className="flex flex-wrap items-baseline gap-x-2.5 text-[20px] leading-snug font-bold group-hover/row:text-brand dark:group-hover/row:text-[#8ab0ff]">
                      {name}
                      {id === START_HERE && <span className="text-[14.5px] font-semibold text-brand dark:text-[#8ab0ff]">Start here</span>}
                    </span>
                    <span className="block text-[14.5px] text-muted">{also}</span>
                  </span>
                  <span className={`text-[15.5px] @4xl:block ${id === "claude-code" ? "font-semibold" : ""}`}>{makes}</span>
                  <span aria-hidden className="text-muted @4xl:hidden"> · </span>
                  <span className="text-[15.5px] @4xl:block">{cost}</span>
                  <span aria-hidden className="text-muted @4xl:hidden"> · </span>
                  <span className="text-[15.5px] @4xl:block">{on}</span>
                  <Plus aria-hidden className={`size-[22px] text-muted transition-transform motion-reduce:transition-none @max-4xl:absolute @max-4xl:top-[18px] @max-4xl:right-0 ${isOpen ? "rotate-45" : ""}`} />
                </button>
              </h3>
              {isOpen && (
                <div id={`${id}-how`} className="pt-3 pb-10">
                  {away && <Elsewhere name={name} id={id} app={app} />}
                  {how({ app, connected })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** For a phone: this needs a computer, so send the page to one. */
function Elsewhere({ name, id, app }: { name: string; id: string; app: App | null }) {
  const url = `${location.origin}/start${id === "other" ? "" : `/${id}`}${app ? `?app=${app.id}` : ""}`;
  return (
    <div className="mb-8 rounded-[16px] bg-surface px-5 py-4 ring-1 ring-line">
      <p className="text-pretty"><b>{name} needs a computer.</b> Send yourself this page and open it there. Or use Claude chat, above, which works on this device.</p>
      <Buttons>
        {"share" in navigator ? <button onClick={() => void navigator.share({ url }).catch(() => {})} className={primary}><Share aria-hidden className="size-4" /> Send it to yourself</button> : <CopyButton text={url} main>Copy the link</CopyButton>}
      </Buttons>
    </div>
  );
}
