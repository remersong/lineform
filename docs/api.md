# HTTP API (v1)

Base URL comes from config (`EUCLID_API_URL`). JSON everywhere. Errors use one shape:
```json
{ "error": { "code": "unknown_collection", "message": "Collection 'foo' is not declared in euclid.json" } }
```

## Authentication
| Caller | Credential | Header |
|---|---|---|
| Web shell | Session cookie (HttpOnly, from Google sign-in) | `Cookie` |
| iOS hub | Session token | `Authorization: Bearer <session token>` |
| CLI | Personal access token (`eu_pat_…`) | `Authorization: Bearer eu_pat_…` |
| MCP clients | OAuth 2.1 access token (see `cli-mcp.md`) | `Authorization: Bearer …` |
| Mini apps (SDK) | App token from `/launch` | `Authorization: Bearer <app jwt>` |

App tokens are accepted **only** on `/v1/data/*` and `/v1/errors`. Account-level credentials are **rejected**
on `/v1/data/*`. Data access always goes through an app token.

CORS: `/v1/data/*` and `/v1/errors` allow any origin, including `null` (web sandboxed iframes) and
`euclid://<appId>` (iOS), and never use cookies. Everything else
allows only the shell origins in config.

## Account
| Method & path | Body → Response |
|---|---|
| `GET /v1/auth/google` | Starts Google sign-in (`?surface=web\|ios\|cli`) |
| `GET /v1/auth/google/callback` | Creates the session; web: sets the cookie and redirects to the shell; iOS: redirects to `euclid-auth://callback#token=…`; CLI: shows a one-time code |
| `POST /v1/auth/logout` | → `204`, revokes the session |
| `GET /v1/me` | → `{ id, email, displayName }` |
| `POST /v1/tokens` | `{ label }` → `{ token }` (CLI PAT; shown once) |
| `DELETE /v1/me` | → `204` (M4; cascades everything the account owns) |

## Apps
| Method & path | Body → Response |
|---|---|
| `GET /v1/apps` | → `{ owned: App[], shared: App[] }` |
| `POST /v1/apps` | `{ name, slug?, icon?, color?, orgId? }` → `App` |
| `GET /v1/apps/:appId` | → `App & { liveDeployment?, role }` |
| `PATCH /v1/apps/:appId` | `{ name?, icon?, color? }` → `App` (admin+) |
| `DELETE /v1/apps/:appId` | → `204` (owner) |
| `POST /v1/apps/:appId/launch` | `{ deploymentId? }` → `{ deployment, bundle: { baseUrl, files }, appToken, appTokenExpiresAt }` |
| `DELETE /v1/apps/:appId/data?env=preview` | → `204` (admin+; `env=prod` requires `confirm: app slug` in body) |
| `GET /v1/apps/:appId/export` | → archive of the source snapshot and all prod documents (M4) |

`launch` without `deploymentId` uses the live deployment and `env=prod`. With `deploymentId`, it needs admin+
and gives `env=preview`.

## Deployments
| Method & path | Body → Response |
|---|---|
| `POST /v1/apps/:appId/deployments` | `{ baseDeploymentId?, files: Record<path, string \| null>, message?, bundle? }` → `Deployment` (`ready` with a valid bundle, otherwise `source_only`) |
| `PUT /v1/deployments/:id/bundle` | `{ files: Record<path, base64>, filesJson }` → `Deployment` (`ready`), or `{ failed: true, buildLog }` → `failed`. Admin+, only while `source_only` |
| `GET /v1/apps/:appId/deployments` | → `Deployment[]` (newest first) |
| `GET /v1/deployments/:id` | → `Deployment & { buildLog }` |
| `GET /v1/deployments/:id/source` | → `{ files: Record<path, string> }` |
| `POST /v1/apps/:appId/promote` | `{ deploymentId }` → `App` (admin+, deployment must be `ready`) |

Limits: 2 MB of source per deployment. Only text files. Paths must be relative with no `..`.

## Data (app token only; app and env come from the token)
| Method & path | Body → Response |
|---|---|
| `POST /v1/data/:collection` | `data` → `Doc` |
| `GET /v1/data/:collection/:id` | → `Doc` |
| `PUT /v1/data/:collection/:id` | `data` → `Doc` (create-or-replace; id must match `^[A-Za-z0-9_-]{1,64}$`; replacing an existing doc follows the update rules for the mode) |
| `PATCH /v1/data/:collection/:id` | partial `data` → `Doc` |
| `DELETE /v1/data/:collection/:id` | → `204` |
| `POST /v1/data/:collection/query` | `{ where?, orderBy?, limit?, cursor? }` → `{ items, nextCursor? }` |

## Errors (app token)
`POST /v1/errors` with `{ message, stack?, context? }` → `202`. Rate limited to 30/min per app per user.

## Members (M1) & invites (M3)
| Method & path | Body → Response |
|---|---|
| `POST /v1/apps/:appId/members` | `{ email, role }` → `Member` (admin+; the account must already exist, otherwise `404`) |
| `GET /v1/apps/:appId/members` | → `Member[]` |
| `PATCH /v1/apps/:appId/members/:accountId` | `{ role }` (admin+, can't demote owner) |
| `DELETE /v1/apps/:appId/members/:accountId` | → `204` |
| `POST /v1/apps/:appId/invites` | `{ role, expiresInDays?, maxUses? }` → `{ url }` |
| `POST /v1/invites/:token/accept` | → `App` |

## Bundles
`GET /b/:sig/:deploymentId/*path` serves built files from KV. `sig` is an HMAC over
`deploymentId + accountId + expiry` and is valid for 1 hour. Responses carry the CSP from `security.md`.

## Error codes
`unauthorized` 401 · `forbidden` 403 · `not_found` 404 · `invalid_request` 400 · `unknown_collection` 400 ·
`doc_too_large` 413 · `quota_exceeded` 429 · `rate_limited` 429 · `build_failed` 422 · `conflict` 409.
