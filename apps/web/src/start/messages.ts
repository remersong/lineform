// The messages people give their AI. They say what to do and where to read more, not how to behave (ADR-040: the guide's four
// rules cover that).
import facts from "../../public/start/ais.json";
import { NAME } from "../brand";
import type { App } from "../api";

const SITE = location.origin;

/** The messages the iPhone app gives too are in the file they share. */
function shared(id: string, app?: App | null) {
  const ai = facts.ais.find((a) => a.id === id)!;
  const fill: Record<string, string> = { name: NAME, site: SITE, app: app?.name ?? "", appId: app?.id ?? "", slug: app?.slug ?? "" };
  return (app ? ai.change! : ai.message!).replace(/\{(\w+)\}/g, (whole, key: string) => fill[key] ?? whole);
}

/** Not every chat can do this: a normal ChatGPT chat reads the page, then can't run anything. So it says where to go instead. */
const REACH = (app?: App | null) =>
  `If a command is blocked, use your own approval prompt so I can allow it. If you can't run commands here at all, don't ask me to: tell me, and send me to ${SITE}/start/paste${app ? `?app=${app.id}` : ""}`;
/** For AI that works on files on a computer (Claude Code, Cursor). */
export const computerMessage = (app?: App | null) =>
  app
    ? `Set up ${NAME} on this computer so you can change my app "${app.name}" (its short name is ${app.slug}).\nThe instructions are at ${SITE}/start.md\n${REACH(app)}`
    : `Set up ${NAME} on this computer so you can make an app for me.\nThe instructions are at ${SITE}/start.md\n${REACH()}`;

/** For AI with a computer of its own (Grok): the person signs in on theirs, from a link (ADR-049). */
export const cloudMessage = (app?: App | null) => shared("grok", app);

/** For a chat connected to Lineform (MCP). */
export const connectorMessage = (app?: App | null) => shared("mcp", app);

/** For Codex, connected the same way. If it was sent to a chat that isn't connected, that should end in a link, not in terminal steps. */
export const codexMessage = (app?: App | null) =>
  `${connectorMessage(app)} If you don't have ${NAME}'s tools in this chat, stop and send me to ${SITE}/start/codex${app ? `?app=${app.id}` : ""} instead of using the terminal.`;

/** For an AI that's open in a project someone already has. */
export const projectMessage = `Make a ${NAME} app out of this project, so I can use it on my phone and share it.
Leave this project as it is: download the helper to a temporary folder, and make the app next to this project, by running \`new\` from here with --in "..".
First read how it works: ${SITE}/start.md and then AGENTS.md in the app's folder. If part of this project can't work there, tell me before you start.
${REACH()}`;

/** An idea someone wrote down earlier and chose to make, on their phone or on Home: #idea=… After the #, so it's never sent to us. */
export const pickedIdea = () => new URLSearchParams(location.hash.slice(1)).get("idea")?.trim().slice(0, 1000) ?? "";

/** The start of a message, for the person to finish in their AI. If they send it as it is, the AI asks. */
export const toFinish = (message: string, app?: App | null) => `${message}\n\nWhat I want${app ? " to change" : ""}: ${app ? "" : pickedIdea()}`;

/** Links that open Claude with something already filled in. The person still reads it and sends it, or adds it, themselves. */
export const claudeCodeLink = (message: string) => `claude://code/new?q=${encodeURIComponent(message)}`;
export const claudeChatLink = (message: string) => `https://claude.ai/new?q=${encodeURIComponent(message)}`;
/** Its page in Claude's directory, where one button connects it. The public site only: other copies use the link below. */
export const claudeListing = "https://claude.ai/directory/lineform";
export const claudeConnectorLink = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(NAME)}&connectorUrl=${encodeURIComponent(`${SITE}/mcp`)}`;
/** The plugin (ADR-058), for people who use Claude Code in a terminal. */
export const claudePluginCommand = `claude plugin install lineform --marketplace ${SITE}/claude/marketplace.json`;

const FORMAT = `Put all the files in ONE code block, so I can copy everything with one button. Not a block per file, and not a canvas or files to download. Mark each file inside it like this, whole, with nothing left out ("the rest stays the same" won't work):

\`\`\`
FILE: lineform.json
the whole file
END FILE

FILE: src/App.tsx
the whole file
END FILE
\`\`\`

Your code is used exactly as you send it. I can't edit it, so if you notice a mistake, fix it in the file instead of telling me about it.
If your answer gets cut off, I'll ask you to go on from the file you were in.`;
const AGAIN = "all in one code block, in the same format (FILE: path, the whole file, END FILE)";

const block = (path: string, text: string) => `FILE: ${path}\n${text.trimEnd()}\nEND FILE`;

/** Files a new app starts with on the copy-and-paste path: just enough to run, so nothing of the template's notes app is left over. */
export const PASTE_BASE = ["index.html", "src/main.tsx", "src/index.css"];

/** Everything a chatbot that can't open links or files needs, in one message. */
export function pasteMessage(template: Record<string, string>, existing?: { name: string; files: Record<string, string> } | null) {
  // The guide's commands are for AI that can run them.
  const guide = (template["AGENTS.md"] ?? "").replace(/## Four rules[\s\S]*?(?=## Files\n)/, "").replace("`EXAMPLES.md` has three complete small apps, one per way of sharing. Start from whichever is closest.", "");
  const turns = (template["EXAMPLES.md"] ?? "").split(/\n(?=## )/).find((s) => s.startsWith("## Turns")) ?? "";
  const files = existing ? Object.entries(existing.files) : PASTE_BASE.map((p) => [p, template[p] ?? ""] as const);
  return `${existing ? `Help me change my ${NAME} app "${existing.name}". First ask me what I want to change.` : pickedIdea() ? `Make me a ${NAME} app. What I want: ${pickedIdea()}\nIf something important isn't clear, ask me one short question first. Then write it.` : `Make me a ${NAME} app. First ask me what it should do, in one short question. Write it once I've answered.`}

You can't run anything here, so I'll paste your answer into ${NAME}, which builds it and tells us if something's wrong.

${FORMAT}

${existing ? "Send only the files you change." : `Send lineform.json, src/App.tsx, src/data.ts and any others the app needs. The files at the end are already there: leave them out unless you change them.`}
Don't ask me for passwords or API keys here: those go on the app's page in ${NAME}.

----- How to build a ${NAME} app -----

${guide.trim()}

----- A complete example -----

${turns.trim()}

----- ${existing ? "The app as it is now" : "Files that are already there"} -----

\`\`\`\n${files.map(([p, t]) => block(p, t)).join("\n\n")}
\`\`\`
`;
}

export const problemsMessage = (problems: string[]) => `${NAME} built that, but found mistakes that are likely to break it when it runs:\n\n${problems.join("\n")}\n\nSend the whole of each file you change to fix them, ${AGAIN}.`;
export const continueMessage = (path: string) => `Your answer was cut off in the middle of ${path}. Send ${path} again from its start, then the files that were left, ${AGAIN}.`;
export const fixMessage = (errors: string[]) => `${NAME} couldn't build that:\n\n${errors.slice(0, 20).join("\n")}\n\nSend the whole of each file you change to fix it, ${AGAIN}.`;
export const noCodeMessage = `Send the code as text in this chat, ${AGAIN}.`;
export const missingMessage = (missing: string[]) => `I didn't get ${missing.join(" or ")}. Send ${missing.length > 1 ? "them" : "it"} ${AGAIN}.`;
/** Goes at the end of every later request on the copy-and-paste path. */
export const sameFormat = `Send the whole of each file you change, ${AGAIN}.`;
