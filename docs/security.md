# Security

We run untrusted code (mini apps) next to other users' data. These are the invariants. Code review checks
every change against them.

## Invariants
1. **A mini app never holds an account-level credential.** It gets only app tokens: 15-minute JWTs scoped to
   one app, one env, one user and one role.
2. **Tenancy comes from the token, never from the request.** `app_id`, `env`, `sub` and `role` are read from
   the verified token. The one endpoint that names another app (`/v1/exports/:appId/...`, ADR-025) only reads that
   app's exported shared/readonly collections, and only if the token's app declares it in `reads` and has the same
   owner or a grant.
3. **Every `documents` query includes `app_id = $token.app and env = $token.env`.** This is enforced in one data
   access module. Route handlers never write raw SQL against `documents`.
4. **Access modes are evaluated on the server** from the manifest of the deployment named in the token
   (`dep` claim). Prod tokens are only ever issued for the current live deployment, so nobody can pick an older
   manifest with looser rules. Pinning a deployment means a preview token, which needs admin.
5. **Apps are isolated from each other and from the shell by origin** (see the architecture isolation table).
   The web shell never adds `allow-same-origin` to an app iframe while apps and the shell share a host.
6. **Deployments are immutable**, so a promoted bundle can't be changed underneath its users.

## Content Security Policy for app bundles
```
default-src 'none';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
img-src … plus https://<each host in "connects">;
connect-src ${EUCLID_API_URL} plus https://<each host in "connects">;
frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'
```
Apps reach the Euclid API and the hosts their euclid.json declares, nothing else (ADR-025; built by `appCsp` in
`@euclid/contracts`, so every surface uses the same policy). Web: response header on `/b/*` (plus
`frame-ancestors 'self'`). iOS: the launch response's `csp`, sent as a header by the `WKURLSchemeHandler`. Desktop and
web previews use the same function. Spike S1 confirmed WebKit enforces it on custom-scheme responses
(`connect-src` and `script-src` both blocked and reported).

## Threat model (initial)
| Threat | Mitigation |
|---|---|
| App reads another app's data | Invariants 2 and 3, plus per-app origins |
| App steals the user's session | Session only in the shell (invariant 1) and origin isolation |
| App exfiltrates data to a third party | CSP `connect-src` limited to the API and declared hosts, which everyone can see in the app's info; `form-action 'none'`; no `allow-popups`/top navigation in the iframe sandbox. iOS: navigation delegate blocks leaving `euclid://` |
| App sends people (or data in a link) to another site | Links open only through `ui.open`: http(s) only, only for the app on screen on iPhone, and only from a tap on the web (the browser blocks the rest). The site's address is always showing |
| A member escalates privileges | Roles come from `app_members` at launch time, tokens are short-lived, and role changes take effect at the next refresh (≤15 min) |
| Malicious build input (path traversal, giant files, hostile imports) | Path validation, 2 MB source cap, import allowlist. The server never builds (ADR-017); builds run on the developer's own device |
| Malicious uploaded bundle | Only app admins can upload. The server checks size caps, allowed paths and content types, and `files.json` hashes. A bundle is no more trusted than code its admin could write anyway, and CSP plus origin isolation contain it at runtime |
| Resource abuse | Quotas and rate limits (`data-model.md`), per-account app limit, build rate limit |
| Reminder action used to write somewhere it shouldn't | The action's `set` runs with an app token for the **same** app and user that registered the rule, so it's subject to that app's access modes like any SDK call. Rule ids are namespaced by app id. The hub validates rules with Zod and caps them at 10 per app |
| App steals an API key | Keys for `services` stay on the server (encrypted, write-only); apps only get the proxied response |
| Service proxy used to reach internal or arbitrary hosts | Only the declared https URL with a public hostname, path kept under its base, redirects not followed, request headers allowlisted, rate limited |
| App reads another app's private data | Only `shared`/`readonly` collections can be exported (checked when deploying and again on every read); the provider's owner grants other owners' apps |
| Agent damages data | No data write tools in MCP; deploys are previews; preview data is separate from prod |
| Leaked CLI or MCP token | Hashed at rest, revocable, `last_used_at` shown in Account |
| Phishing app inside the hub, imitating the hub's login | The shell never asks for credentials inside app content, and the app frame is visually distinct. Reporting arrives with sharing in M4 |

## Open questions
- ~~Does WebKit isolate IndexedDB per custom-scheme host?~~ Yes (S1, simulator). Re-confirm on a device.
- Is the iframe sandbox enough on web until we have a usercontent domain, given that apps can't use storage
  there? (Yes, per current analysis. Re-check when ADR-008 is executed.)
