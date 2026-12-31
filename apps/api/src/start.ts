// What an AI coding tool reads and downloads to set itself up (ADR-040): the instructions at /start.md and the helper at
// /lineform.mjs. Both have this site's own address written in, so they work the same on a development server.
import { Hono } from "hono";
import type { AppEnv } from "./env";

export const startRoutes = new Hono<AppEnv>();

const text = { "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" };

startRoutes.get("/start.md", (c) => {
  const { origin } = new URL(c.req.url);
  const local = c.env.DEV_AUTH === "1";
  return c.body(
    `# Set up Lineform on this computer

These are instructions for an AI coding tool (like Codex or Claude Code) working for someone who wants to make an app.
Lineform runs small apps on phones and the web, with the database, sign-in and sharing already there. The person may not
write code, so run these steps for them. It's a small independent service: its privacy policy is at ${origin}/privacy, its terms at ${origin}/terms.

## First, can you do this here?
You need to run commands yourself, on the person's computer or one of your own, and those commands need to reach ${origin}. Being able to
open this page doesn't mean you can. Check with step 1 before you say you're ready or ask for anything.

**If you have no way to run commands** (most normal chats), or they can't reach ${origin} and you have no real way to get
that allowed, stop here:
- Don't ask the person for permission. Their yes in the chat can't change this.
- Don't give them commands to run, and don't ask them to set up a computer for you.
- Tell them in a sentence or two that this chat can't do it, and give them this link: ${origin}/start/paste (or the one in their message, if it
  has one). It has a message to paste into any chat, this one included, and works on a phone. You write the app there and Lineform builds it.

**If your tool can ask the person to allow a command**, use that, not a question in the chat. The commands use the network, and keep a sign-in and a cache in \`.lineform\` in
the home folder, so your sandbox may need permission for that.

1. Check for Node, version 18 or newer:
   \`\`\`
   node --version
   \`\`\`
   If it's missing or older, offer to help the person install the LTS version from https://nodejs.org. If they'd rather not install anything, send them to
   ${origin}/start: Codex and Claude chat can make apps without it.

2. Download the helper, one file that everything below uses (in Windows PowerShell, it's \`curl.exe\`):
   \`\`\`
   curl -fsSL ${origin}/lineform.mjs -o lineform.mjs
   \`\`\`

3. Sign in. **If the person is at this computer**, a browser window opens for the person to sign in themselves; this command waits for them, up to 5 minutes:
   \`\`\`
   node lineform.mjs login
   \`\`\`
   **If this computer is your own**, in the cloud or anywhere the person can't see its screen, run this instead:
   \`\`\`
   node lineform.mjs login --link
   \`\`\`
   It prints a link. Send it to the person and wait: they open it in their own browser, sign in and press Allow. Don't open it yourself. When
   they say they've done it, run the same command again to finish.
${local ? "   This is a development server, so instead ask the person which email they signed in to the site with, and run `node lineform.mjs login --email THEIR_EMAIL`.\n" : ""}
4. If they haven't said what the app should do, ask. Then make it, with a short name:
   \`\`\`
   node lineform.mjs new "App name"
   \`\`\`
   It makes a folder for the app, says where, and opens it. That folder is the person's to keep, so tell them where it is. If they
   want it somewhere else, add \`--in "folder"\`. (On a computer of your own they can't see it. Every version you save is kept in Lineform, so
   just send them the link that \`save\` prints.)
   (To change an app they already have: \`node lineform.mjs apps\`, then \`node lineform.mjs open <app>\`.)

5. Read \`AGENTS.md\`, in that folder, and work there from now on. It says how to build the app, and has the commands to check it,
   show it, save it and make it live.
`,
    200,
    { ...text, "Content-Type": "text/markdown; charset=utf-8" },
  );
});

startRoutes.get("/lineform.mjs", async (c) => {
  const { origin } = new URL(c.req.url);
  const file = await c.env.ASSETS.fetch(new URL("/helper/lineform.txt", origin));
  // The site answers unknown paths with its own page, so check it's really the helper.
  if (!file.ok || !file.headers.get("Content-Type")?.startsWith("text/plain")) return c.text("The helper isn't available on this server.", 404);
  const body = new Blob([`globalThis.LINEFORM_ORIGIN = ${JSON.stringify(origin)};\n`, await file.arrayBuffer()]);
  return c.body(body.stream(), 200, { ...text, "Content-Type": "text/javascript; charset=utf-8" });
});
