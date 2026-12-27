# Changing the name

Lineform replaced a working name on 2026-12-26 (ADR-041). This page is for next time: what a new name
touches, what gets harder to change as people use Lineform, and what can't be changed at all.

## What is permanent, and from when
| What | Now | Fixed from |
|---|---|---|
| iPhone app ID | `dev.lineform.hub` | The first build uploaded to Apple. A different ID is a different app: people would install it again. Nobody sees it, so it can keep an old name |
| Package names on npm | Not published | The first publish. The name can be replaced, but the old packages stay up for whoever uses them |
| Old versions of apps | Each keeps the names it was built with | Always: versions never change. After a rename they can be read, but not made live again |

## What gets harder with more people
| What | Now | Why |
|---|---|---|
| Names inside apps | `lineform.json`, `@lineform/sdk`, `lineform.data`, `useLineform`, `--lineform-*` | They're in files on other people's computers, and in every app they've published. While we own every app we can convert them all; after that, both names have to work, probably for good |
| Web address | See `docs/deploy.md` | In links people sent, webhooks other services call, Google sign-in and Claude's connector. The old address has to keep forwarding |
| App link scheme | `lineform://` | In invite links people sent, and installed iPhone apps only know the one they were built with |
| The helper | `lineform.mjs`, `~/.lineform`, `.lineform/` in each app's folder | Already on people's computers |

## What is easy at any time
The name people read (`apps/web/src/brand.ts`, the `<title>` in `apps/web/index.html`, `Brand.name` in `apps/ios/Sources/Logo.swift`,
`CFBundleDisplayName` in `apps/ios/project.yml`, the live address in `Server.live` in `apps/ios/Sources/Session.swift`), the App Store name if it's free, the logo, docs, and our own code. Database columns,
token claims and bridge message types have no name in them. Keep it that way.

## How to do it
Pick a name that is one word, only letters, and not part of another word used in the code: search for it first.

1. **On a branch, replace the name everywhere** in its three forms (`lineform`, `Lineform`, `LINEFORM`), in file names too. Leave out
   `pnpm-lock.yaml`, `THIRD_PARTY_NOTICES.md` and `apps/api/src/generated`, which are made by commands, and what names the live site
   in `apps/api/wrangler.jsonc` (step 4).
2. **Make the generated files again:** `pnpm install`, `node apps/api/scripts/make-template.mjs`, `node scripts/licenses.mjs notices`,
   `xcodegen generate` in `apps/ios`. Then read what a replacement can't get right: this page, "The name" in `CLAUDE.md`, and
   `docs/decisions.md`.
3. **Check it:** `git grep -i oldname` finds only this page and the live address. Typecheck, tests, the end-to-end tests in each app's
   README, and the iPhone app in the Simulator.
4. **The live site's address:**
   - Add `https://<new address>/v1/auth/google/callback` to the Google sign-in client, next to the old one.
   - Rename the Worker, in its settings in the Cloudflare dashboard. Its address follows, and it keeps its secrets and live-data hubs
     (tried 2026-12-26). Don't deploy under a new name instead: that makes a second Worker with no secrets, and `SECRETS_KEY` can't
     be read back out of the first.
   - Change its name and `MCP_RESOURCE` in `wrangler.jsonc`, and deploy.
   - Deploy `scripts/old-address` under the old name, which forwards everything to the new address.
   - The database can't be renamed in place. Only we see its name.
5. **Convert the apps,** right after that deploy: `rename-apps.ts` in `packages/cli/scripts` (how to run it is at the top). Without
   `--save` it only checks that they all build. From the deploy until this finishes, apps don't open. Once other people own apps,
   don't do this: make the new version accept both names instead.
6. **On our own computers:** app folders (`lineform.json`, `.lineform/`), `~/.config/lineform`, and the iPhone app, installed again.
   People sign in again at a new address, and add it again in Claude.
