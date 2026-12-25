# CLI and MCP

Both are thin clients over the HTTP API (`api.md`). Neither has privileges the API doesn't already grant.

## CLI: `euclid`
Node package `@euclid/cli`. Config lives in `~/.config/euclid/config.json`. Each project's link is stored in
`.euclid/project.json` (`{ appId, apiUrl }`), which is git-ignored.

Built so far: `login` (dev login against a local API until Google sign-in ships), `whoami`, `create`, `link`,
`status`, `deploy` (builds locally first; a failing build or leftover conflict markers never become a deployment;
refuses if the app moved on since the folder's start version unless `--force`), `promote`, `deployments`, `pull`
(replaces the folder's files with a version; refuses to overwrite local changes unless `--force`). No merging (ADR-022).
Not yet: `dev`, `logs`, `members`.

| Command | Does |
|---|---|
| `euclid login` | Opens browser → shell login → creates a PAT → stores it |
| `euclid create <name>` | Copies `templates/react`, creates the app, writes `.euclid/project.json` |
| `euclid link <app>` | Links the current directory to an existing app |
| `euclid dev` | Runs Vite plus a **dev harness**: a page at `localhost:5173/__euclid` that frames the app like the web shell, does the bridge handshake and issues preview-env app tokens |
| `euclid deploy [-m msg]` | Uploads the changed source relative to the last deployment, waits for the build, prints the log and a preview link |
| `euclid promote [n]` | Promotes deployment `n` (default: latest ready) to live |
| `euclid deployments` | Lists deployments |
| `euclid logs [--errors]` | Shows recent build logs or runtime errors |
| `euclid members [add <email> --role member\|admin \| rm <email> \| ls]` | Manages app members (invite links arrive in M3) |
| `euclid pull [n]` | Writes deployment `n`'s source to the current directory (how you recover or move machines) |

The CLI builds locally with native esbuild before uploading (ADR-017), using the same builder package as the web
shell, so CLI and browser builds must use the same template and dependency versions. The builder's allowlist is published as `@euclid/template-deps`, which the
template depends on.

## MCP server (built 2026-12-24)
Implemented in `apps/api/src/mcp.ts`; `apps/api/scripts/mcp-e2e.mjs` plays a client end to end. Differences from the
plan below: tools take `version` numbers (`baseVersion` in `deploy`); `list_deployments` is `list_versions`; approving
creates an `mcp` access token (shown under Account → Connected, revocable) and every tool calls the regular API with
it; drafts are built when the person opens the returned link (ADR-017), so `promote` refuses unbuilt versions.
A remote MCP server at `${EUCLID_API_URL}/mcp` (Streamable HTTP), served by `apps/api`. Auth is OAuth 2.1. Claude.ai custom connectors register with a
Client ID Metadata Document (seen in spike S3), and other clients use dynamic client registration, so support
both (CIMD needs the `global_fetch_strictly_public` compatibility flag). Implement it with
`@cloudflare/workers-oauth-provider`, using the shell login as the authorize step. Claude Code connects to the
same URL.

### Tools
| Tool | Input | Output |
|---|---|---|
| `list_apps` | none | apps with role and live deployment number |
| `create_app` | `{ name, icon?, color? }` | app plus a deployment of the unmodified template |
| `get_app_source` | `{ appId, deploymentNumber? }` | all source files (default: latest deployment) |
| `deploy` | `{ appId, baseDeploymentNumber, files: {path: content \| null}, message }` | `{ deploymentNumber, status: "source_only", validationErrors, previewUrl }`. It is built when an admin opens it in the web shell (ADR-017) |
| `promote` | `{ appId, deploymentNumber }` | confirmation |
| `list_deployments` | `{ appId }` | number, status, message, created_via, live flag |
| `get_runtime_errors` | `{ appId, deploymentNumber?, limit? }` | recent errors with stacks |
| `query_data` | `{ appId, env, collection, limit? }` | **read-only** sample of documents, so the agent can see real data shapes |
| `list_requests` | `{ appId?, status? }` | changes people asked for (open by default), across apps or for one |
| `resolve_request` | `{ appId, requestId, status }` | mark a request done or dismissed, after the person agreed |

Spike S3 showed that without these, an agent guesses: Claude wrote a manifest with no `collections` and used
`localStorage` instead of the SDK. The docs resource, `create_app` returning the template, and `deploy` returning
real build errors are what close that gap, so treat them as required for M2, not polish.

### Resources and prompts
- Resource `euclid://docs/sdk`: the contents of `sdk.md`'s app-facing sections, the template's `CLAUDE.md`
  and the dependency allowlist.
- Prompt `build_app`: a structured starting prompt (gather requirements → manifest → UI → deploy preview →
  ask the user to try it → promote).

### Agent safety rules (enforced by the server, not just by the prompt)
- `deploy` always creates a **preview**. Only `promote` affects users. Tool descriptions tell agents to get the
  user's confirmation before promoting.
- `query_data` is read-only, and there are no data write or delete tools. Agents change data shape through
  code, not by editing records.
- A manifest change that removes a collection, or changes its access mode, produces a build **warning**, which
  the agent has to show the user.
- Write tools are rate limited (30 deploys per hour per app).
