# The plugin for ChatGPT and Codex

Our MCP server (`cli-mcp.md`) with a listing around it, for the directory ChatGPT and Codex share (ADR-057). The package is `plugins/openai`: `plugin.json` has the listing and the
review cases, `.mcp.json` the server and how it signs people in. OpenAI's rules: https://developers.openai.com/plugins/deploy/submission

## Before submitting
- [x] **Google sign-in is open to everyone** (`deploy.md`).
- [x] **An OpenAI Platform account with a verified identity.** The directory shows that name as the maker: Robert Glazer.
- [x] **A video of the review cases** in Codex on a Mac, and in ChatGPT on the web and an iPhone: `demos/films/review.mp4`, linked as `review.demo_recording_url`.
- [ ] **The review account is back to its four demo apps.** Filming added apps and published the Freezer change that case 3 asks for. Delete the account from its Account page, then sign in as the reviewer again (`deploy.md`).
- [x] The privacy, terms and support pages say who runs Lineform, by the same name (`MAKER` in `Legal.tsx`).

## Submitting
1. Pack it: `cd plugins/openai && zip -r ~/Desktop/lineform-plugin.zip . -x ".*DS_Store"`
2. At https://platform.openai.com/plugins choose **Upload new or existing plugin**, then the zip.
3. Under **MCPs**, press **Connect**. It shows a token. Put it on the site, then verify:
   `cd apps/api && npx wrangler secret put OPENAI_CHALLENGE --env production`. It shows at `/.well-known/openai-apps-challenge`.
4. Sign in as the reviewer when it asks (**Reviewer sign-in**, below the Google button), and wait for the scan of the tools.
5. Under **Review details**, enter the reviewer's username, `app-review@lineform.invalid`, and the password in `REVIEW_PASSWORD`. Say: "On the sign-in page, open Reviewer sign-in. Drafts build in the
   browser, so open the link ChatGPT gives you and keep it open."
6. **Submit for review.** The answer comes by email. After a yes, nothing is public until someone presses **Publish**.

## If it asks why a tool is labelled as it is
| Tools | Label | Why |
|---|---|---|
| `list_apps`, `read_guide`, `get_app_source`, `check_build`, `list_versions`, `get_runtime_errors`, `get_server_log`, `list_requests`, `query_data` | Read-only | They only return things from the person's own account |
| `create_app`, `deploy` | Writes, not destructive | They add an app or a draft. Nothing is replaced, and only the people who run the app can open a draft |
| `promote` | Destructive | It changes the version everyone in the app gets |
| `resolve_request` | Destructive | It closes a request somebody else made |

None is open-world: they only reach the person's Lineform account.

## After it's published
- Change the Codex steps in `apps/web/src/start/steps.tsx`: the message can start with the plugin, and Codex offers to install it. Then nobody has to open Settings.
- New texts or icons: raise `version`, pack and upload again. New or changed tools are picked up from the server, usually within a day.
- Try the package without submitting it: put it in a local marketplace and run `codex plugin marketplace add <folder>`, then `codex plugin add lineform@<its name>`.
