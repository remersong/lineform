# Brief: people, connections and sharing in Lineform apps

A starting point for designing this from scratch. It lists what's needed, not a solution. Earlier attempts
(ADR-033, `docs/people.md`, the web Docs "Sharing and people" page) got convoluted; don't inherit their names or
structure unless they hold up on their own.

## Context
Lineform is a personal-software platform: people build small apps (React, on Lineform's hosting and database) and
share them with others, who open them in the Lineform iPhone hub or on the web. Every app uses Lineform accounts,
so nobody signs up inside an app. An app is shared by its maker (or by people who have it) with a link or by adding
someone; having the app is what "being in the app" means.

## Goals
- Developers (often building with an AI agent) can pick how their app handles people and get it working with very
  little code. Lineform handles accounts, invites, connections and groups on the backend.
- Developers can use Lineform's screens for this, the same screens in their own words, or build their own on top of
  Lineform's calls.
- People understand and control who they're connected with and who sees their things.
- It can be complex for developers if it's well documented, but the docs must also show creators the *kinds of apps*
  they can make, clearly.

## Scenarios it must handle (from the owner)
1. A personal tool: each person's data is theirs; most apps are like this. This should be the default.
2. A fully open app: everyone who has the app sees everything from everyone; the only privacy is having the app.
   The owner expects to build many of these. Optionally, everyone in it is also connected.
3. You're connected with the person who shared the app with you, and you can also connect with people you didn't
   invite.
4. You join with no connections and see nothing anyone else shared; you connect with people inside the app to see
   their things.
5. You're invited, join with no connection, then send the person who invited you a connection request.
6. A roommate app: you share it with your roommates and they join your group and are connected; you also share it
   with a friend, who uses it with his own roommates in his own group. Being able to form groups matters.
7. Whether sharing the app connects people is up to the developer, not automatic.
8. Leaving (a group, or the app) and what happens to the person's data should be up to the developer, not fixed.

## Things raised along the way
- There are two different ways people get connected: when the app is shared with them, and inside the app later.
  Docs must never blur them.
- Read and write access are different; don't use one label for both without saying so.
- People-level settings (relationships) and data-level rules (per collection) must not be mixed up.
- There are no in-app roles today. The only roles are the app's owner and people given build access ("admin" in the
  code), who can change the app. Don't invent moderators unless needed.
- Safety: blocking, and probably reporting (app stores require both for apps where strangers interact).
- The app's server code can read everything; anything it returns to a person should respect that person's access.
- Connections should count per app (connecting in one app shouldn't expose data in another). Later idea, not now:
  apps that can start from all your Lineform-wide connections.

## What's built today (live)
- Accounts; app members with roles owner/admin/member; invite links with codes and optional approval.
- Lineform-wide connections plus connections per app; connection requests; People pages (web and iPhone).
- Sharing presets in `lineform.json` (`together`, `community`/`pairs`, `circles`, `spaces`, `solo`) and per-collection
  access modes (`private`, `shared`, `collect`, `readonly`).
- Groups as "spaces" (each with its own people and data), switched per session.
- SDK: `lineform.members()`, `lineform.people.open/invite/connect/pick/request/accept/decline/disconnect`,
  `lineform.space(s)`; the shell shows notices for actions apps take.
- Server: `ctx.members`, `ctx.spaces`, `ctx.invites`, `ctx.people`.
- Examples: Ballot (open), Picks (connections-only), Pantry (a group per household).

The design should say what to keep, rename or remove from this.

## Deliverable
A clear model, explained in plain language without jargon or padding, with a reference for developers and a short
set of example apps showing what each setup feels like to use. Then, once agreed, the changes to build.
