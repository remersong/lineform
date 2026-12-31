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
   Who can see an item is one SQL condition, used by lists, single reads, cards and `ctx.data.as`; an item "on" another
   is checked against the first item of its chain (ADR-034). Someone who can't see an item gets `404`, not `403`.
   Live updates carry collection names only.
   The same condition leaves out people with a block between them, at every step of an `on` chain, so an app can't forget
   to (ADR-035). It doesn't apply to what a group shares, to `readonly` or to admins reading `collect`.
5. **Apps are isolated from each other and from the shell by origin** (see the architecture isolation table).
   The web shell never adds `allow-same-origin` to an app iframe while apps and the shell share a host.
6. **Deployments are immutable**, so a promoted bundle can't be changed underneath its users.
7. **An app's server isolate is shared by everyone using that version**, so nothing about a caller (who, which group) is part of
   it. The API passes a Lineform object fixed to that caller with each call (`runServer`; `test/server-callers.test.ts`).
8. **Guests are closed out unless something lets them in** (ADR-047). Routes take app tokens through `requireAppToken`, which refuses guests; only data,
   errors, live updates and the app's server use the one that doesn't. A collection without `guests` gives them nothing, and an app's server gets
   them only in `guests.requests`. Every guest call checks the link, the visit and the guest in the database, so shutting someone out is immediate.

## Content Security Policy for app bundles
```
default-src 'none';
script-src 'self' 'wasm-unsafe-eval';
worker-src 'self' blob: data:;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
img-src … plus https://<each host in "connects">;
media-src 'self' data: blob: plus https://<each host in "connects">;
connect-src ${LINEFORM_API_URL} plus https://<each host in "connects">, 'self' data: blob:;
frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'
```
`'wasm-unsafe-eval'` allows WebAssembly and not `eval` (ADR-051). Workers start from `blob:` or `data:`, which carry the same policy, so they reach
no more than the page. Previews that are one page also allow `blob:` scripts, for their workers; they already run inline script.
On the web, `'self'` is written as the site's address: Safari 26.5 blocks an app's own files in a sandboxed frame otherwise.
Apps reach the Lineform API and the hosts their lineform.json declares, nothing else (ADR-025; built by `appCsp` in
`@lineform/contracts`, so every surface uses the same policy). Web: response header on `/b/*` (plus
`frame-ancestors 'self'`). iOS: the launch response's `csp`, sent as a header by the `WKURLSchemeHandler`. Desktop and
web previews use the same function. Spike S1 confirmed WebKit enforces it on custom-scheme responses
(`connect-src` and `script-src` both blocked and reported).

## Threat model (initial)
| Threat | Mitigation |
|---|---|
| App reads another app's data | Invariants 2 and 3, plus per-app origins |
| App steals the user's session | Session only in the shell (invariant 1) and origin isolation |
| App exfiltrates data to a third party | CSP `connect-src` limited to the API and declared hosts, which everyone can see in the app's info; `form-action 'none'`; no `allow-popups`/top navigation in the iframe sandbox. iOS: the web view refuses to leave the app (`StayInApp`). The guard script (ADR-053, `packages/contracts/src/guard.ts`) takes away what CSP doesn't cover: WebRTC, frames made by the page, and link hints. Try it with `packages/contracts/scripts/try-guard.mjs` (Chrome, and Safari on the iPhone Simulator) |
| App hides data in the name of a site it tries to go to | Not stopped: Chrome and WebKit can look up or connect to a site before refusing to go there. Nothing is sent over it, but the name itself can carry a few characters. Reports and takedowns are the answer |
| The person who made an app reads people's private things | Every read, the viewer, the download and AI tools go through the same rules as the app. An app's server reads others' private items only with `serverReads`, which people see. A new version that shows more waits for a yes, and never opens up older items (ADR-053) |
| Something in a page's code passes on what people type | Possible for an app that shares, has a server or connects anywhere, and people are told. "Only you can see what you add" is said only when it can't |
| Someone removed from an app keeps using it | Membership is checked on every call, so it ends at once |
| App sends people (or data in a link) to another site | Links open only through `ui.open`: http(s) only, only for the app on screen on iPhone, and only from a tap on the web (the browser blocks the rest). The site's address is always showing |
| A member escalates privileges | Roles come from `app_members` at launch time, tokens are short-lived, and role changes take effect at the next refresh (≤15 min). Being removed works at once |
| Malicious build input (path traversal, giant files, hostile imports) | Path validation, 2 MB source cap. npm packages come only from npm's registry, are checked against the app's lock, and their install scripts never run (ADR-042). The server never builds (ADR-017); builds run on the developer's own device |
| Malicious npm package in an app | It runs as part of the app, so it can reach what the app can: that app's data for the person using it, and the hosts lineform.json declares. Not other apps, the account or other sites (CSP and origin isolation). The lock keeps a version from changing underneath an app |
| Malicious uploaded bundle | Only app admins can upload. The server checks size caps, allowed paths and content types, and `files.json` hashes. A bundle is no more trusted than code its admin could write anyway, and CSP plus origin isolation contain it at runtime |
| App runs down the battery, or mines coins, with workers or WebAssembly | It stops when the app closes. Anyone in the app can report it, and moderators can take it down |
| App runs code in a worker or as WebAssembly that wasn't in the version people were given | It gets what the app's own code gets: the same data, the same declared hosts. JavaScript could already do as much by carrying an interpreter |
| Resource abuse | Quotas and rate limits (`data-model.md`), per-account app limit, build rate limit |
| Reminder action used to write somewhere it shouldn't | The action's `set` runs with an app token for the **same** app and user that registered the rule, so it's subject to that app's access modes like any SDK call. Rule ids are namespaced by app id. The hub validates rules with Zod and caps them at 10 per app |
| App steals an API key | Keys for `services` stay on the server (encrypted, write-only); apps only get the proxied response |
| A webhook's answer acts as a page on our site (it shares the address people sign in at) | Only JSON or plain text goes out, with a sandboxing CSP and `nosniff`; cookies and redirects are dropped, and our cookies never reach the app (`hookRoutes`) |
| App leaks a server secret | Values are encrypted, write-only for people, and readable only by that app's server for names it declares. An app's own code can still send one out, as with any server |
| Runaway webhooks or jobs | 120 webhook calls a minute per app, jobs every 5 minutes at most and 10 per app, the same CPU limits as requests, 500 log entries kept |
| Service proxy used to reach internal or arbitrary hosts | Only the declared https URL with a public hostname, path kept under its base, redirects not followed, request headers allowlisted, rate limited |
| App reads another app's private data | Only `shared`/`readonly` collections can be exported (checked when deploying and again on every read); the provider's owner grants other owners' apps |
| Agent damages data | No data write tools in MCP; deploys are previews; preview data is separate from prod |
| Leaked CLI or MCP token | Hashed at rest, revocable, `last_used_at` shown in Account |
| App learns who someone is, or where they are, without them knowing | Name and picture only after a yes, enforced by the API for the app, its server, cards and people lists. Email never. Location and reminders are asked per app (ADR-046) |
| Harmful app, or an account that keeps making them | Anyone in an app can report it to Lineform's moderators, who can take it down or close the account (`reports.ts`). Tokens already out last up to 15 minutes. Every report is looked at, the most serious first |
| A minor opening an app for adults | Everyone gives a birth month once. The API checks it against the app's rating when opening, joining and drawing cards, so a shell can't skip it. Someone can still lie, as with any declared age. Tokens already out last up to 15 minutes after a rating goes up (ADR-052) |
| A maker calling an adult app harmless | Anyone in it can report the rating. Moderators can raise it, or take the app down |
| Learning how old someone is | The birth month is never in an API answer, and apps, their makers and other people get nothing about it. It's replaced by "adult" at 18, and never stored for someone under 13 |
| Someone sends you their own sign-in link (`/connect/…`), to get into your account | The page says what it gives, who for, and to say no unless you just asked an AI for it. Links last 15 minutes and work once; what they gave shows in Account, where it can be disconnected. A person can still be talked into it (ADR-049) |
| Guessing a guest link's code, or a PIN an app asks for | Links have a long random token. Wrong tries are counted before they're checked: 8 per address in 15 minutes, 40 per link in an hour. 40 an hour can still find a 4-digit PIN in days, so the guide asks for 6 digits or more |
| A guest link passed on, or found | It does only what the app opened to guests. The owner sees who came by it, and turns it off or changes the code, which works at once. Someone on a turned-off link can't tell what it was for |
| A guest pretending to be someone | Their name is shown as a guest's. If the app's server named them, they can't change it |
| A visitor filling an app with junk | 60 writes a minute each, and guests can fill at most half of an app's items |
| Secrets in an app's code, seen before getting in | The code loads before the app's own door. Lineform can't prevent this, so the guide says never to put them there |
| Someone faking a Sign in with Apple token, or reusing one from another app | The signature is checked against Apple's keys, and it must be for our app, in date, and carry this sign-in's nonce (`apple.ts`) |
| App Review's password getting out | It opens one ordinary account with sample apps, never anyone else's. Off unless the secret is set; change or delete the secret after a review |
| Slurs in names | A short word list for people, apps and groups (`words.ts`), then reports |
| Phishing app inside the hub, imitating the hub's login | The shell never asks for credentials inside app content, and the app frame is visually distinct. Anyone in an app can report the people behind it; those reports go only to Lineform's moderators (ADR-035) |
| Someone unwanted: harassment, spam | No lists of strangers unless the app turns them on, and only people you can find can be asked to connect. Blocking covers every app. Reports keep a copy of the item, and go to the app's owner and admins (without the reporter's name) and to Lineform |
| Being put in an app without agreeing | Adding someone sends an invitation, and they join by accepting. The sender's right to add people is checked again then. Blocking deletes invitations both ways, and one person can have 100 waiting |
| Learning which apps someone uses | A profile shows apps only to friends, only once the person has chosen to show them, and never one its owner keeps off profiles. The same rule covers "apps you both have", and inviting someone who already has a "connections" app answers as if they didn't |
| Harmful or tracking pictures | Only JPEG, PNG and WebP by their bytes, up to 200 KB, served with a fixed type, `nosniff` and an empty CSP. Shells re-draw the photo first, which drops its location. Pictures need no sign-in to load: the address is random, and changes with each new picture |
| Probing for whether someone blocked you, or is in an app | Asking to connect answers the same `404` for a stranger, someone you can't find and a block. A block can still be guessed, since the person disappears |

## Open questions
- ~~Does WebKit isolate IndexedDB per custom-scheme host?~~ Yes (S1, simulator). Re-confirm on a device.
- Is the iframe sandbox enough on web until we have a usercontent domain, given that apps can't use storage
  there? (Yes, per current analysis. Re-check when ADR-008 is executed.)
