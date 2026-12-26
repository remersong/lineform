# Product

## One line
Personal software, without infrastructure: a place where small, user-owned apps live, opened from a native
iPhone app or a desktop browser, and built by people or by AI agents.

## Origin
Two real apps triggered this:
1. **Gym tracker.** It records which machines one person uses and their settings. No existing app fits that
   routine. It ended up as a Claude artifact, which works, but opening it means digging through a conversation.
2. **Quote tool.** Employees of an air-duct cleaning company build quotes on job sites and the quotes land in
   the owner's database. It was built as a mobile website, and mobile websites feel bad to use.

Both are small, specific, and worth having. Neither justifies an App Store listing, a server, or a database
someone has to run.

## Principles
1. **Apps belong to users.** Code, data and configuration can be exported.
2. **Infrastructure is invisible.** Storing data shouldn't require knowing what Postgres is.
3. **One app, every device.** The same bundle runs in the iOS hub and the web shell.
4. **AI is a development tool, not a runtime dependency.** A finished app works without any AI calls.
5. **Personal apps are first-class.** Apps don't need to grow, monetize, or attract users.
6. **Simple doesn't mean limited.**

## Users
| Persona | Example | Needs |
|---|---|---|
| Builder (initial) | Technical person using Claude Code | CLI, SDK, MCP, fast deploys, good errors |
| Agent-assisted builder (M2) | The gym-tracker owner, chatting with Claude on a phone | MCP connector in Claude.ai; source is built in the web shell when opened (ADR-017) |
| App user | A quote-tool employee | Log in, open the app, it works. Never sees code |

## Product areas
- **Library.** The home screen: the user's own apps, launched in one tap.
- **Shared with me.** Apps other people shared, with the user's role in each.
- **Development.** Deployments, preview/live, logs, members. Mostly lives on web; read-mostly on iOS.
- **Create.** For now: create an app and connect an agent (shows the CLI command and MCP connector URL).
  A built-in conversational builder comes later.

## Scope decisions (current)
- **Apps cannot call external APIs.** Network access is limited to the Lineform API. (Revisit after M3.)
- **No offline writes.** Apps open offline from cache; saving needs a connection. (Revisit after M3.)
- **Mini apps can't be monetized.** This also sidesteps App Store in-app purchase rules.
- **One template:** Vite + React + TypeScript + Tailwind, with an allowlist of dependencies.
- **No browser IDE.** External agents and editors are the IDE.
- **No public marketplace.** Sharing is by invite only.

## Non-goals
Website builder · generic code chatbot · app marketplace · replacement for professional dev environments ·
proprietary language · a database or hosting product of our own.

## Lifecycle vocabulary
- **App:** the long-lived thing with a name, owner, members and data.
- **Deployment:** an immutable build of a source snapshot. Each deployment is `preview` or has been promoted.
- **Live:** the deployment members get when they open the app (`apps.live_deployment_id`).
- **Env:** `prod` (opened via live) or `preview` (opened via a specific deployment). Each env has its own data,
  so experiments can't damage real records.

## The experience (web first, same on iOS)
Three people: the **builder** (technical, CLI or Claude Code), the **asker** (describes changes to Claude, never sees
code) and the **user** (someone an app is shared with). The asker and the user are who the product is for.

1. **Daily use:** the library is a launcher. One click and the app fills the window. Recent apps come first, and each
   app has its own bookmarkable address.
2. **The change loop** (the core of the product): Claude sends a new version → the app shows "new version ready to
   try" with Claude's one-line description → try it as a draft (real app, test data) → **Use this version**, or go
   back to Claude. If a live version misbehaves, **Go back to the previous version** is one click. Words are human:
   live, draft, previous version. Never "deployment #4, source_only".
3. **When something breaks:** a calm message instead of a blank frame. Owners get "Go back to the previous version";
   people it's shared with get "Reload". The error is already recorded for Claude.
4. **The app page:** versions in plain words, name/icon/color, data export (you own it), delete.
5. **Sharing** (after the iPhone hub): invite by email or link, roles described as "can use it" / "can use and
   change it".
6. Later: first-visit starter apps and a "Connect Claude" walkthrough, a read-only data view, ⌘K app switching, an
   installable desktop app.

## Foundation apps
The first apps built on Lineform are chosen to exercise the platform, not just to demo it (ADR-014):
1. **Feedback.** Bug reports and ideas about Lineform, filed from inside the hub. It uses `collect` mode
   (members see their own reports, the owner sees all), which is the same shape as the quote tool. The builder
   uses it daily, and later it becomes the default way testers report problems.
2. **Meds.** A private daily tracker for the builder's medication (venlafaxine). It nags with iOS notifications until the day's dose is marked taken, including from a lock-screen button. It also introduces the first native capability, reminders (ADR-015).

The gym tracker and the quote tool remain the target apps for their real users, once the Apple account (gym
tracker) and M3 (quote tool) are in place.

## MVP definition of done
See `roadmap.md` milestones M1–M3. In short: two apps run side by side in the hub on an iPhone and on desktop.
An agent can change them from a chat without losing data, and can fix bugs reported in Feedback. The quote tool
runs multi-user with employees and an owner.
