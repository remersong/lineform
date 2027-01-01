// The messages people give their AI. They say what to do and where to read more, not how to behave (ADR-040: the guide's four
// rules cover that).
import { NAME } from "../brand";
import type { App } from "../api";

const SITE = location.origin;

/** Not every chat can do this: a normal ChatGPT chat reads the page, then can't run anything. So it says where to go instead. */
const REACH = (app?: App | null) =>
  `If a command is blocked, use your own approval prompt so I can allow it. If you can't run commands here at all, don't ask me to: tell me, and send me to ${SITE}/start/paste${app ? `?app=${app.id}` : ""}`;
/** For AI that works on files on a computer (Codex, Claude Code). */
export const computerMessage = (idea: string, app?: App | null) =>
  app
    ? `Set up ${NAME} on this computer so you can change my app "${app.name}" (its short name is ${app.slug}).\nThe instructions are at ${SITE}/start.md\n${REACH(app)}${idea ? `\n\nWhat I want to change:\n${idea}` : ""}`
    : `Set up ${NAME} on this computer so you can make an app for me.\nThe instructions are at ${SITE}/start.md\n${REACH()}${idea ? `\n\nWhat I want:\n${idea}` : ""}`;

/** For AI with a computer of its own (Grok): the person signs in on theirs, from a link (ADR-049). */
export const cloudMessage = (idea: string, app?: App | null) =>
  `Use the terminal on your own computer to ${app ? `change my ${NAME} app "${app.name}" (its short name is ${app.slug})` : `make me an app with ${NAME}`}.\nThe instructions are at ${SITE}/start.md\nTo sign in, run \`node lineform.mjs login --link\` and send me the link it prints. I'll open it myself: don't sign in for me.\nSend me the link to each draft you save.${idea ? `\n\nWhat I want${app ? " to change" : ""}:\n${idea}` : ""}`;

/** For Codex, connected the same way. If it was sent to a chat that isn't connected, that should end in a link, not in terminal steps. */
export const codexMessage = (idea: string, app?: App | null) =>
  `${connectorMessage("", app)}\nIf you don't have ${NAME}'s tools in this chat, stop and send me to ${SITE}/start/codex${app ? `?app=${app.id}` : ""} instead of using the terminal.${idea ? `\n\nWhat I want${app ? " to change" : ""}:\n${idea}` : ""}`;

/** For a chat connected to Lineform (MCP). */
export const connectorMessage = (idea: string, app?: App | null) =>
  app ? `Use ${NAME} to change my app "${app.name}" (its id is ${app.id}).${idea ? ` What I want to change:\n${idea}` : ""}` : `Use ${NAME} to make me an app.${idea ? ` What I want:\n${idea}` : ""}`;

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
export function pasteMessage(idea: string, template: Record<string, string>, existing?: { name: string; files: Record<string, string> } | null) {
  // The guide's commands are for AI that can run them.
  const guide = (template["AGENTS.md"] ?? "").replace(/## Four rules[\s\S]*?(?=## Files\n)/, "").replace("`EXAMPLES.md` has three complete small apps, one per way of sharing. Start from whichever is closest.", "");
  const turns = (template["EXAMPLES.md"] ?? "").split(/\n(?=## )/).find((s) => s.startsWith("## Turns")) ?? "";
  const files = existing ? Object.entries(existing.files) : PASTE_BASE.map((p) => [p, template[p] ?? ""] as const);
  return `${existing ? `Change my ${NAME} app "${existing.name}".` : `Make me a ${NAME} app.`} What I want:
${idea}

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

/** What they want, and how it should look if they said. */
export const wants = (idea: string, looks: string) => [idea.trim(), looks.trim() && `How it should look: ${looks.trim()}`].filter(Boolean).join("\n\n");

export const problemsMessage = (problems: string[]) => `${NAME} built that, but found mistakes that are likely to break it when it runs:\n\n${problems.join("\n")}\n\nSend the whole of each file you change to fix them, ${AGAIN}.`;
export const continueMessage = (path: string) => `Your answer was cut off in the middle of ${path}. Send ${path} again from its start, then the files that were left, ${AGAIN}.`;
export const fixMessage = (errors: string[]) => `${NAME} couldn't build that:\n\n${errors.slice(0, 20).join("\n")}\n\nSend the whole of each file you change to fix it, ${AGAIN}.`;
export const noCodeMessage = `Send the code as text in this chat, ${AGAIN}.`;
export const missingMessage = (missing: string[]) => `I didn't get ${missing.join(" or ")}. Send ${missing.length > 1 ? "them" : "it"} ${AGAIN}.`;
export const changeMessage = (change: string) => `${change}\n\nSend the whole of each file you change, ${AGAIN}.`;

export const IDEAS: { name: string; text: string }[] = [
  { name: "Whose turn it is", text: "An app for the people I live with to keep track of chores. Each chore shows whose turn it is. When someone taps Done, it goes to the next person. Anyone can add or remove chores." },
  { name: "Grocery list", text: "A grocery list my household shares. Anyone can add things and check them off while they shop. Checked things move to the bottom, and there's a button to clear them. Suggest things we buy often." },
  { name: "Films with friends", text: "My friends and I keep a list of films we've seen, each with a rating out of 5 and a sentence about it. I want to see what my friends thought, and keep a list of what I want to watch." },
  { name: "Plants to water", text: "A list of my plants with a photo and how often each needs water. Show the ones that need it today at the top. When I tap one, it's watered and moves down. Remind me in the morning if any need water." },
];
