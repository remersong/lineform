# Lineform in Claude's directory

**Published** on December 31, 2026: https://claude.ai/directory/lineform. `/start/mcp` and `/docs/ai` link there. Edits to the listing go through review.

People browse Anthropic's directory inside Claude. We submit our MCP server (`cli-mcp.md`) as a **connector** first. The Claude Code plugin (`plugins/claude`) is a second
submission. Both go through https://claude.ai/directory/manage, from a paid Claude account. Anthropic's rules: https://claude.com/docs/connectors/building/submission and
https://claude.com/docs/connectors/building/review-criteria

## What the rules ask of our server
- Every tool has a `title`, also in its `annotations` (the form reads it there), and says whether it reads, adds or changes something. `mcp-e2e.mjs` checks both, and calls every tool.
- Descriptions say what a tool does, not how Claude should behave, and never tell it to use or avoid other tools.
- The privacy policy and instructions can be read without running scripts (`apps/web/scripts/prerender.mjs`).
- `/docs/ai` is the public documentation: setup, examples and what to do when something's wrong.

## What to put in the form
| Asks for | Answer |
|---|---|
| Server URL | `https://lineform.remersong.workers.dev/mcp`, the same for everyone |
| Name | Lineform |
| One line | Make small apps for your household, friends or team by asking for them, and open them on your phone. |
| Categories | Productivity, Development tools |
| Documentation | https://lineform.remersong.workers.dev/docs/ai |
| Privacy policy | https://lineform.remersong.workers.dev/privacy |
| Support | https://lineform.remersong.workers.dev/support, or the address on it |
| Icon | Leave it: Claude uses our `/favicon.ico` (`apps/web/public`) |
| Slug | `lineform`. It can't change once it's published |
| Before connecting | A free Lineform account, which people can make while connecting. A browser, because drafts build in it |
| Reads or writes | Both |
| Company | Robert Glazer, https://lineform.remersong.workers.dev |
| Signing in | Required, OAuth. Claude identifies itself with a Client ID Metadata Document, or registers (DCR) |
| Whose API | Our own |
| Health data, sponsored content | No |

**Description:**

> Describe a small app, like a chore list for the people you live with or a log of films with friends, and Claude makes it. Lineform builds it, keeps its data, signs people in and
> puts it on phones and the web, so there's nothing to set up or host.
>
> With Lineform connected, Claude can make a new app or change one you have, save each change as a draft that only the people who run the app can open, and make it live when you say so.
> It can also look up the errors people ran into and the changes they asked for.
>
> Drafts build in your browser, so Claude gives you a link to keep open while it works. Lineform is meant for small apps used by people who know each other, not for public websites or
> apps that take payments.

**Uses:**
1. Make me an app for the people I live with to keep track of chores, showing whose turn it is.
2. In my Turns app, add a way to skip your turn, and save it as a draft so I can try it first.
3. Did anyone run into errors in my apps this month? Fix what you can.

The form keeps the tool list from when the connector was last connected. After changing tools, disconnect and connect it again in Claude, then choose it again in step 1 and
check the sign-in method is still the detected one. Answers are lost if the tab is closed.

If a reviewer writes to ask for a way in, it's the review account (`deploy.md`). Its password goes to them by email, never in the form.

## The plugin, after that
It needs a `LICENSE`, a README of 40 words or more, and to be in a public GitHub repo as plain files. The helper is built, minified and over their 256 KB limit, so a person at Anthropic would
have to look at it. Splitting it up, or shipping it readable, may be quicker.
