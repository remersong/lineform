# People, connections and sharing (design, ADR-033)

Status: proposed 2026-12-25, for review before building.

## The idea
Your Lineform account is your identity in every app: apps never have sign-up, passwords or their own accounts.
On top of that, Lineform keeps **connections**: the people you know here. Sharing is how connections form, and how
they're used: share any app with a connection in a tap, or pick people inside an app ("assign to Sam") without the app
building any of it.

How sharing behaves is the developer's choice: a few prebuilt **modes**, each one line in `euclid.json`, with options
to let the person sharing or the person joining decide.

## Concepts
- **Account.** One per person. Apps get `euclid.user` (id, name) and nothing else unless the person allows it.
- **Connection.** Two accounts that know each other on Lineform, remembered across apps. Each person sees theirs on a
  People page (web and iPhone) and can remove any. Apps never get a list of your connections; they get only the people
  you pick (below).
- **Space.** A group of people inside an app who share its data. Most apps have one space: the app itself (today's
  model). Apps can have many: each household in a grocery app is its own space, with its own list and its own people.
- **Member.** Someone in an app (or one of its spaces), with a role: owner, admin, member.

## Modes (`euclid.json` → `"sharing"`)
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
euclid.user;                                   // { id, displayName }: always there, no sign-in code
await euclid.members();                        // the people in this app (or this space)

// One call for "send to", "assign to", "share with": a native picker over the person's connections.
// The app learns only who was picked. Picking someone not in the app offers to invite them.
const [sam] = await euclid.people.pick({ title: "Assign to", multiple: false });

await euclid.people.invite();                  // the share sheet for this app/space, mode applied

// Spaces (when "groups": "spaces")
euclid.space;                                  // { id, name }: the space this session is in
await euclid.spaces.list();                    // spaces you're in
await euclid.spaces.create("Our flat");        // and switch to it
```
On the server: `ctx.user`, `ctx.space`, `ctx.members()`. For an app's own rules (join with a code, approve requests),
the server can add someone to a space or connect two people: `ctx.spaces.add(userId)`, `ctx.people.connect(a, b)`.
That's the way around the presets: Lineform accounts underneath, the app's rules on top.

## Data and security
- Documents gain a `space_id`. In single-group apps it's the app's one space, so nothing changes for existing apps.
- App tokens carry the space; every query is scoped by `app_id + env + space` from the token, never the request
  (the existing invariant, one level finer). Access modes (`private`, `shared`, `collect`, `readonly`) apply within a
  space.
- Connections are stored once per pair with where they came from (which app, which mode). Removing a connection
  never removes anyone from an app.
- Pickers and invites go through the shell's own UI, so an app can't add people or read connections behind your back.

## Later, separately
- **Guest links**: use part of an app without an account (vote from a link). Needs anonymous, revocable identities.
- **Sign in with Lineform** for websites outside Lineform.

## Build order (once approved)
| # | Ticket | Acceptance |
|---|---|---|
| P1 | Connections: table, formed by joining per mode; People page on web and iPhone; share an app with a connection in one tap | Joining a `together` app connects you with everyone; `pairs` with the sharer only |
| P2 | `euclid.people.pick` and `invite` through the shell (web dialog, native sheet on iPhone) | Ballot can "ask Sam" from a picker without its own sharing code |
| P3 | Spaces: `space_id` on documents, space in tokens, SDK and server `ctx.space`, space switcher | Two households in one grocery app never see each other's lists |
| P4 | `choose` options in the share sheet and on joining | The sharer picks "just me"; the joiner confirms connections |
| P5 | Server escape hatches (`ctx.spaces.add`, `ctx.people.connect`) | An app lets people join with a code |
