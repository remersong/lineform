# The helper, the CLI and MCP

All three are thin clients over the HTTP API (`api.md`). None has privileges the API doesn't already grant. How they fit
together, and what we tell AI tools, is ADR-040. `/start` shows people how they differ.

## The helper: `lineform.mjs`
One file that AI coding tools (Codex, Claude Code) download from the site and run with Node 18 or newer. It's the CLI's
operations (`@lineform/local`) packed by `packages/cli/scripts/build-helper.mjs`, with `src/site-host.ts` in place of the parts
that need this repo: the builder (esbuild's wasm), the libraries, the types and the template come from the site.

| Command | Does |
|---|---|
| `login [--link] [--email <you>]` | Signs in through the browser; keeps a token per site in `~/.lineform/config.json`. `--link` is for an AI on a computer of its own (ADR-049): it prints a link for the person to open in their browser and stops, and finishes when it's run again. `--email` is for development servers |
| `new "<name>" [--in <folder>]` | Makes an app in a folder of its own, and opens that folder: the template, `AGENTS.md` and `CLAUDE.md` (the same guide), `EXAMPLES.md`, types in `.lineform/types`, `.claude/launch.json` so Claude Code can show the preview, and `.claude/settings.json` so it can run the everyday commands without asking (ADR-058) |
| `open <app> [--in <folder>]` | The same, for an app you already have |
| `apps` | Your apps' short names |
| `check` | Builds, then checks the code for mistakes that only show when it runs (names that don't exist, wrong props). Lists the app's npm packages and what each adds. Saves no version, but writes `lineform.lock.json` |
| `look [--tap <name>] [--type <text>] [--dark]` | A picture of the app at phone size, `.lineform/look.png`, after tapping and typing in the order given, with the text on the screen. Uses the Chrome or Edge on the computer, hidden |
| `preview [--port N]` | The app at `http://localhost:4321` with test data, rebuilt on every save. Prints what the app and its server log |
| `save "<what changed>" [--force]` | Builds, then saves a draft |
| `live [n]` | Makes the newest built version (or `n`) live |
| `logs [--drafts]` | What the app's server printed, its errors, webhooks and jobs, for the live version or for drafts and previews |
| `versions`, `pull [--force]`, `update` | Lists versions; replaces the folder's files with the newest; gets the newest helper |

- `GET /start.md` has the setup steps an AI follows, starting with whether it can run commands at all. A normal chat can't, so it's told to send
  the person to `/start/paste` instead of asking for permission or handing them commands. The messages `/start`
  (ADR-060) gives for a new app name no app, so the AI makes one; from an app's own page they name it.
- The site also serves `GET /lineform.mjs`, the helper with the site's address written in, and
  `/helper.json` the hashes of the files it fetches, which it keeps in `~/.lineform/cache`. npm packages apps use (ADR-042) are kept there too, in `npm/`, until they go unused for 60 days.
- The app's folder is the person's to keep, so it's always somewhere they can find: the folder they opened the AI in if that's
  empty, else a new one inside it with the app's name. If the AI was opened in a temporary or hidden folder, or inside another app, it
  goes in `Documents/Lineform`. It can be moved: the link to the app and the helper are inside it.
- A folder downloaded from `/start` has the helper in it and no app yet. `check` works without an account; the first `preview`, `look` or `save` makes the app and links the folder.
- The preview's page never gets the account's token: it asks the helper for short-lived preview tokens. The helper answers only
  on `localhost`, and only to requests with its own header.
- Unlike in the real shells, the preview's frame isn't sandboxed: AI tools' browsers show nothing in a sandboxed one.
- The code check is `packages/builder/src/typecheck.ts`, packed with TypeScript into `/builder/typecheck.mjs`. The web shell runs it
  too, for versions from a chat and for copy and paste.
- Test it with `packages/cli/scripts/helper-e2e.sh <base url>` against a local API.

## The Claude Code plugin
`plugins/claude`: a skill, `/lineform:app`, with the helper next to it (ADR-058). The web shell's build zips it with the helper it just made
(`apps/web/scripts/make-claude-plugin.mjs`), and the site serves the zip and the list Claude Code installs it from:

```sh
claude plugin install lineform --marketplace https://lineform.remersong.workers.dev/claude/marketplace.json
claude plugin update lineform@lineform    # later, to get a newer one
```
- The site's address is the plugin's `homepage`. There's no version number: Claude Code uses the zip's hash, so a new helper is a new version.
- The skill's `allowed-tools` has to match the commands in its text word for word, or Claude Code asks. Keep the list in step with `ROUTINE` in `packages/cli/src/lineform.ts`.
- Check it with `claude plugin validate plugins/claude`. To try it against a local API, unzip `apps/web/public/claude/lineform.zip`, change the address on the first line of `lineform.mjs`,
  and start `claude --plugin-dir <folder>`.

## CLI: `lineform`
Node package `@lineform/cli`. Config lives in `~/.config/lineform/config.json`. Each project's link is stored in
`.lineform/project.json` (`{ appId, apiUrl }`), which is git-ignored.

Built so far: `login` (dev login against a local API until Google sign-in ships), `whoami`, `create`, `link`,
`status`, `deploy` (builds locally first; a failing build or leftover conflict markers never become a deployment;
refuses if the app moved on since the folder's start version unless `--force`), `promote`, `deployments`, `pull`
(replaces the folder's files with a version; refuses to overwrite local changes unless `--force`). No merging (ADR-022).
Not yet: `dev`, `logs`, `members`.

| Command | Does |
|---|---|
| `lineform login` | Opens browser → shell login → creates a PAT → stores it |
| `lineform create <name>` | Copies `templates/react`, creates the app, writes `.lineform/project.json` |
| `lineform link <app>` | Links the current directory to an existing app |
| `lineform dev` | Runs Vite plus a **dev harness**: a page at `localhost:5173/__lineform` that frames the app like the web shell, does the bridge handshake and issues preview-env app tokens |
| `lineform deploy [-m msg]` | Uploads the changed source relative to the last deployment, waits for the build, prints the log and a preview link |
| `lineform promote [n]` | Promotes deployment `n` (default: latest ready) to live |
| `lineform deployments` | Lists deployments |
| `lineform logs [--errors]` | Shows recent build logs or runtime errors |
| `lineform members [add <email> --role member\|admin \| rm <email> \| ls]` | Manages app members (invite links arrive in M3) |
| `lineform pull [n]` | Writes deployment `n`'s source to the current directory (how you recover or move machines) |

The CLI builds locally with native esbuild before uploading (ADR-017), using the same builder package as the web
shell, so CLI and browser builds must use the same template and dependency versions. What comes with Lineform is listed in the builder; npm packages are the
same everywhere because of the app's lock (ADR-042).

## MCP server
A remote server at `/mcp` (Streamable HTTP), in `apps/api/src/mcp.ts`. `node apps/api/scripts/mcp-e2e.mjs <base url>` plays a
client end to end (on a port other than 8787, start the API with `--var MCP_RESOURCE:http://localhost:<port>/mcp`).
Auth is OAuth 2.1 through `@cloudflare/workers-oauth-provider`, with Lineform's sign-in as the authorize step. Claude.ai registers
with a Client ID Metadata Document (needs `global_fetch_strictly_public`), others with dynamic registration. Approving creates an
`mcp` access token (Account, Connected, revocable), and every tool calls the regular API with it.

### Tools
| Tool | Input | Output |
|---|---|---|
| `list_apps` | none | apps with role and live version |
| `create_app` | `{ name, icon?, color? }` (icon: a Lucide name) | the app, its template as version 1, and the guide |
| `read_guide` | `{ examples? }` | the guide, and three complete apps |
| `get_app_source` | `{ appId, version? }` | all source files (default: newest) |
| `deploy` | `{ appId, baseVersion, files: {path: content \| null}, message }` | the draft's number, mistakes found by reading the code (`lookAt`), and a link |
| `check_build` | `{ appId, version? }` | built (with `fixThese`: mistakes likely to break it when it runs), or the build's errors. Waits up to 20 seconds for the person's browser; if it's still waiting, a link for them to open |
| `promote` | `{ appId, version }` | confirmation. Refuses versions that aren't built |
| `list_versions` | `{ appId }` | number, status, message, where from, live |
| `get_runtime_errors` | `{ appId }` | errors people hit in the last 30 days |
| `get_server_log` | `{ appId, env? }` | What the app's server printed, its errors, webhooks and scheduled jobs, newest first |
| `query_data` | `{ appId, env, collection }` | a **read-only** sample of the documents you can see in the app. Other people's private ones are only counted (ADR-053) |
| `list_requests`, `resolve_request` | | changes people asked for |

Builds happen in the person's browser (ADR-017), on the app's page or the walkthrough. Both build new versions as they arrive, also from
a background tab, and save the errors for `check_build`. The tools tell the AI to hand over the link and wait, not to open it: Codex has a browser
of its own, and opening the page with it asks the person for permission.

Codex and Claude chat both use this (ADR-056). Every tool says whether it only reads, adds a draft or changes something others see (`READS`, `ADDS` and `CHANGES` in `mcp.ts`), which
some AIs use to decide when to ask the person. Give a new tool one of them.
Tools with long answers say so (`LONG`), or Claude Code puts the answer in a file.

The plugin for OpenAI's directory is this server with a listing around it: `docs/plugin.md`.
Claude's directory lists the server itself: `docs/claude-directory.md`, which has the rules for tool titles and descriptions. `/docs/ai` is the page it links to.

### Resource, prompt and instructions
- Resource `lineform://docs/sdk`: the guide (`templates/react/CLAUDE.md`).
- Prompt `build_app`, and the server's `instructions`: the four rules in ADR-040, and nothing about how to talk to the person.

### Safety rules (enforced by the server)
- `deploy` always creates a draft. Only `promote` affects people.
- `query_data` is read-only, and there are no tools to change or delete data.
- 30 deploys per hour per app.
