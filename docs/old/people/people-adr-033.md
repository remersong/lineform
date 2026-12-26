# People, connections and sharing (design, ADR-033)

Status: accepted 2026-12-25 (ADR-033). Built: connections, connections per app, the presets below (together, community, circles, spaces, solo), in-app people screens at three levels (drop-in, worded, fully custom), sharer/joiner choices, and the server toolkit (with join codes and approval).

## The idea
Your Lineform account is your identity in every app: apps never have sign-up, passwords or their own accounts.
On top of that, Lineform keeps **connections**: the people you know here. Sharing is how connections form, and how
they're used: share any app with a connection in a tap, or pick people inside an app ("assign to Sam") without the app
building any of it.

How sharing behaves is the developer's choice: a few prebuilt **modes**, each one line in `lineform.json`, with options
to let the person sharing or the person joining decide.

## Concepts
- **Account.** One per person. Apps get `lineform.user` (id, name) and nothing else unless the person allows it.
- **Connection.** Two accounts that know each other on Lineform, remembered across apps. Each person sees theirs on a
  People page (web and iPhone) and can remove any. Apps never get a list of your connections; they get only the people
  you pick (below).
- **Space.** A group of people inside an app who share its data. Most apps have one space: the app itself (today's
  model). Apps can have many: each household in a grocery app is its own space, with its own list and its own people.
- **Member.** Someone in an app (or one of its spaces), with a role: owner, admin, member.

## Modes (`lineform.json` → `"sharing"`)
| Preset | What sharing does | Good for |
|---|---|---|
| `"together"` (default) | One group. Joining puts you in the app with everyone, and connects you with everyone in it. | Family lists, a group's polls |
| `"pairs"` | One group, but joining connects you only with the person who invited you. Others stay strangers until they connect themselves. | Apps shared with acquaintances, clubs |
| `"spaces"` | Each person starts in their own space. Sharing invites someone into *your* space; other spaces never see each other. Connections form within a space. | Grocery app used by many households, a shared budget |
| `"solo"` | No sharing; the app is personal. | Journals, trackers |

Fine-tuning, when a preset isn't quite it:
```jsonc
"sharing": {
  "groups": "one" | "spaces",                 // one group, or spaces
  "connect": "everyone" | "sharer" | "none",  // what joining does to connections
  "choose": ["sharer", "joiner"]              // who gets asked: the person sharing picks how,
}                                             // the person joining confirms who to connect with
```
With `choose`, the share sheet offers the sharer "Connect them with everyone / just me", and the joiner sees "Also
connect with Alex and Sam?" before joining. Without it, the mode just happens.

## For developers (SDK)
```ts
lineform.user;                                   // { id, displayName }: always there, no sign-in code
await lineform.members();                        // the people in this app (or this space)

// One call for "send to", "assign to", "share with": a native picker over the person's connections.
// The app learns only who was picked. Picking someone not in the app offers to invite them.
const [sam] = await lineform.people.pick({ title: "Assign to", multiple: false });

await lineform.people.invite();                  // the share sheet for this app/space, mode applied

// Spaces (when "groups": "spaces")
lineform.space;                                  // { id, name }: the space this session is in
await lineform.spaces.list();                    // spaces you're in
await lineform.spaces.create("Our flat");        // and switch to it
```
## On the server: the same accounts, the same building blocks
An app's server works with the same Lineform accounts and the same sharing; there's no second identity system. Its
requests carry the verified `ctx.user` and `ctx.space`, and it can do everything the platform does, so an app with
unusual rules composes them from these instead of building sharing:
```ts
ctx.user; ctx.space;                                   // who's asking, in which space
await ctx.members();                                   // people in this space, with roles
await ctx.spaces.create({ name, owner: ctx.user.id }); // a new space
await ctx.spaces.add(spaceId, userId, "member");       // add, change role, remove
await ctx.spaces.remove(spaceId, userId);
await ctx.invites.create({ spaceId, role, expires, uses, needsApproval });  // links with your rules
await ctx.invites.approve(requestId);                  // for "ask to join" flows
await ctx.people.connect(a, b);                        // or leave connections to the mode
```
Examples it covers without custom tables: join with a code (an invite with a short code), "ask to join" with
approval, a team space per project, moving someone between spaces, an admin-only member list. All of it shows up in
the shell's own UI (People pages, share sheets), so people always see who's in what.

## Data and security
- Documents gain a `space_id`. In single-group apps it's the app's one space, so nothing changes for existing apps.
- App tokens carry the space; every query is scoped by `app_id + env + space` from the token, never the request
  (the existing invariant, one level finer). Access modes (`private`, `shared`, `collect`, `readonly`) apply within a
  space.
- Connections are stored once per pair with where they came from (which app, which mode). Removing a connection
  never removes anyone from an app.
- Pickers and invites go through the shell's own UI, so an app can't add people or read connections behind your back.

## Later
- **Apps that use your Lineform connections.** Today circles go by connections made in each app, so connecting in a
  book club app never shows your diary in another. Later, an app could opt in to start from all your Lineform
  connections (a "my people" app, a shared calendar), with the person agreeing when they open it. Lineform-wide
  connections barely do anything yet; this is where they could.

## Later, separately
- **Guest links**: use part of an app without an account (vote from a link). Needs anonymous, revocable identities.
- **Sign in with Lineform** for websites outside Lineform.

## Build order (once approved)
| # | Ticket | Acceptance |
|---|---|---|
| P1 | Connections: table, formed by joining per mode; People page on web and iPhone; share an app with a connection in one tap | Joining a `together` app connects you with everyone; `pairs` with the sharer only |
| P2 | `lineform.people.pick` and `invite` through the shell (web dialog, native sheet on iPhone) | Ballot can "ask Sam" from a picker without its own sharing code |
| P3 | Spaces: `space_id` on documents, space in tokens, SDK and server `ctx.space`, space switcher | Two households in one grocery app never see each other's lists |
| P4 | `choose` options in the share sheet and on joining | The sharer picks "just me"; the joiner confirms connections |
| P5 | Server sharing API (`ctx.spaces`, `ctx.invites` with codes and approval, `ctx.people`) | An app lets people join with a code, and another with "ask to join", without its own tables |
