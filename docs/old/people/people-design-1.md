# People and sharing: proposed design

Status: **proposal, not agreed or built** (2026-12-25). Answers `docs/people-brief.md`. If accepted, it replaces ADR-033
and `docs/people.md`.

## The model

Every piece of data in an app has an author, the person who added it. For each kind of data, the developer answers one
question: **who can see it, besides its author?**

| Answer | Who that is |
|---|---|
| `author` | nobody else (the default) |
| `makers` | the people who make the app: its owner, and anyone given build access |
| `connections` | people the author is connected with in this app |
| `group` | everyone in the group it was added in |
| `everyone` | everyone who has the app |

There are no app types or modes to choose. An app has connections because some of its data is seen by connections, and
has groups because some of its data is seen by a group. One app can use several answers for different data.

Three words need exact meanings:

- **Having the app.** You accepted an invite to it. This alone shows you only data marked `everyone`.
- **Connection.** Two people in one app who agreed to see each other's things there. It counts in that app only, and it
  doesn't pass along: if Robin is connected with Alex, and Alex with Dana, Robin and Dana aren't connected.
- **Group.** A named set of people in one app, like a household. You can be in several and look at one at a time.

## What you can make

| App | What it feels like | Settings |
|---|---|---|
| **Journal**: a personal tool | You share it with a friend. They get an empty journal. Neither of you can tell what the other writes. | `entries`: author |
| **Ballot**: an open app | Anyone with the app sees every poll. Having the app is the only gate. | `polls`: everyone |
| **Club board**: open, and everyone connected | Like Ballot. Everyone in it also appears on your People page, so sharing another app with them takes one tap. | `posts`: everyone. Joining connects you with everyone |
| **Picks**: friends' recommendations | You join and see only your own picks. You ask Sam to connect, Sam accepts, and you see each other's. | `picks`: connections |
| **Supper club**: spreads by word of mouth | You join already connected with whoever invited you, and see their dinners. You can ask others too. | `dinners`: connections. Joining connects you with the inviter |
| **Turns**: a roommate app | Your flat shares one chore list. A friend uses the same app with their own flat, and neither flat sees the other. | `chores`: group. Joining connects you with everyone in the group |
| **Feedback**: a drop box | You send a report. Only you and the app's makers see it. | `reports`: makers |
| **Notices**: a few post, everyone reads | The makers post and everyone reads. | `notices`: everyone; only makers change it |

## Two ways to get connected

These happen at different times and have separate settings.

**1. When someone joins** the app, or a group in it. The developer chooses who they become connected with: `nobody`
(default), their `inviter`, or `everyone`. In an app with groups, `everyone` means everyone in the group they joined.
Someone who gets the app without joining a group is connected with nobody by `everyone`.

**2. Inside the app, later.** One person asks and the other accepts. The developer can turn this off.

The people screen puts the person who invited you first. So if joining connected you with nobody, asking your inviter is
the obvious next step.

## Who can change things

Seeing and changing are separate settings. There are three answers for changing:

| `change` | Who can add | Who can edit and delete |
|---|---|---|
| `author` (default) | anyone in the app | the author |
| `viewers` | anyone in the app | anyone who can see it |
| `makers` | makers | makers |

`viewers` is what a shared grocery list needs: anyone in the household can tick off anyone's item. Nobody can ever
change something they can't see.

So that makers can moderate, they can also edit and delete anything in data seen by `makers` or `everyone`. In a
`connections` or `group` collection they have no special powers inside the app.

## Groups

- **You always have one.** Opening a group app for the first time without a group invite starts one of your own, so the
  app works alone. Invite people into it whenever you like.
- **Sharing asks which you mean:** *Invite to Apt 4B* (they join your group) or *Send the app* (they start their own).
- **Only `group` data belongs to a group.** Your `author` data in the same app follows you from group to group.
- **Anyone in a group can invite people to it.** The person who started it can rename it and remove people. If they
  leave, that passes to whoever has been there longest. There are no other roles.

## Leaving

Each collection says what happens to a person's data when they leave: `keep` or `delete`. For `group` data that means
leaving the group; for everything else, leaving the app. Being removed counts as leaving.

| | Default | Why |
|---|---|---|
| `group` data | `keep` | the household's list shouldn't get holes in it |
| everything else | `delete` | it's theirs |

- The leave screen says exactly what will be kept and deleted, and offers a download first.
- Deleted data disappears at once and is erased after 30 days. Rejoining before then brings it back.
- Kept `group` data whose author has left can be changed by anyone in the group, so nothing gets stuck.
- When the last person leaves a group, its data is deleted on the same 30-day terms.
- Leaving the app also ends your connections and groups in it.
- **Disconnecting isn't leaving.** You both stop seeing each other's things at once, and nothing is deleted.
- **Deleting your Lineform account always deletes everything you wrote,** whatever apps say.

## What people see and control

Because the settings say who sees what, Lineform can write the explanation itself, the same way in every app. The join
screen, the share screen and the app's info all show it:

> **Robin invited you to Picks**
> Joining connects you with Robin. You'll see each other's picks.
> People you connect with can see your picks. Nobody else in the app can see your notes.
> Robin makes this app and can see everything in it.

The last line matters. An app's makers can read all its data through its server code and its export, so Lineform never
says "only you can see this".

- **Nobody is put into an app or a group.** You always get an invitation and accept it. (Today, adding someone by email
  or from your connections puts them in straight away.)
- **People page.** Everyone you're connected with, and in which apps; every group you're in; requests waiting. You can
  disconnect, leave or block from there. It's built from your apps: there is no separate Lineform-wide connection.
- **Names.** You see the names of people whose things you could see or ask to see, and no others:

  | App has | Whose names you see |
  |---|---|
  | only `author` or `makers` data | nobody's |
  | `connections` data | everyone in the app if you can ask to connect, else only your connections |
  | `group` data | people in your groups, and your connections, even if it also has `connections` data |
  | `everyone` data | everyone in the app |

- **Data can't quietly become more visible.** Once a live collection holds other people's data, a new version can't let
  more people see it. Making the version live is refused, with the advice to use a new collection. Narrowing is always
  allowed.
- **Changing what joining does** affects people who join from then on. It never connects people already there.

### Safety
- **Block** applies across Lineform: it disconnects you in every app, stops requests and invitations, and hides you from
  each other in people lists and in `everyone` data. It doesn't hide things inside a group you share, because a list
  with invisible items misleads everyone; Lineform offers to leave the group instead.
- **Report** a person or a thing. The app's makers get it, with a copy of what was reported, and so does Lineform.
- Both are in Lineform's own menu in every app where people see each other, so they exist even if the developer adds
  nothing.
- **Invite links** expire after 7 days. If joining connects people with the inviter, the share screen says "Anyone who
  uses this link will be connected with you", next to an *Ask me first* switch.

---

## Developer reference

### `lineform.json`
A complete roommate app:
```jsonc
{
  "name": "Turns",
  "collections": {
    "chores": { "see": "group", "change": "viewers" },
    "done":   { "see": "group" },
    "notes":  {}                       // the author only
  },
  "people": { "connectOnJoin": "everyone" }
}
```

**Each collection** (rules about data):

| Setting | Options | Default |
|---|---|---|
| `see` | `author`, `makers`, `connections`, `group`, `everyone` | `author` |
| `change` | `author`, `viewers`, `makers` | `author` |
| `onLeave` | `keep`, `delete` | `keep` for `group`, else `delete` |

**`people`** (rules about relationships; most apps leave it out):

| Setting | Options | Default |
|---|---|---|
| `connectOnJoin` | `nobody`, `inviter`, `everyone` | `nobody` |
| `connectInApp` | `true`, `false` | `true` if the app uses connections |
| `invite` | `everyone`, `makers`: who can bring people in | `everyone` |

An app uses connections if a collection is seen by `connections`, or if `connectOnJoin` isn't `nobody`.

### Screens
There are three levels, all backed by the same rules:

1. **Lineform's screen:** `lineform.people.open()`
2. **Lineform's screen in your words and color:** `lineform.people.open({ title: "Your circle", message: "…" })`
3. **Your own**, using the calls below. Lineform shows a short notice when your screen changes a connection.

```ts
const people = usePeople();            // [{ id, name, isYou, connection, invitedYou }], live
                                       // connection: "connected" | "asked" | "askedYou" | "none"
await lineform.people.ask(id);           // → "asked", or "connected" if they had already asked you
await lineform.people.accept(id);        // or decline(id)
await lineform.people.disconnect(id);

await lineform.people.invite();          // Lineform's share screen
await lineform.people.pick({ title });   // choose from the people you can see
await lineform.people.report({ id });    // Lineform's report screen; it also offers to block

lineform.group;                          // { id, name }, or null in apps without groups
await lineform.groups.list();
await lineform.groups.create("Apt 4B");
await lineform.groups.open(id);          // switch to it
await lineform.groups.leave(id);         // Lineform confirms first
```
Reading and writing data doesn't change. `useQuery("picks")` returns what this person may see.

### Server
```ts
ctx.data       // acts as the person calling: they get only what they may see and change
ctx.allData    // acts as the app: everything. For totals, checks and cleanup
```
The short name is the safe one. To send someone data they couldn't otherwise see, you have to write `allData`. Code that
runs with no caller, like a schedule, has only `allData`.

For rules the settings don't cover (join by code, approval, a group per project), the server also has
`ctx.people` (list, connect, disconnect), `ctx.groups` (create, rename, add, remove) and `ctx.invites` (codes, limits,
approval). It can only move people who already have the app.

### What this doesn't do
- **Share one item with one person.** Audiences are set per collection, not per document. Use a group for two people, or
  the server.
- **Give people roles inside a group.** Use the server.
- **Carry connections from one app into another.** Left for later, as the brief says.

---

## The brief's scenarios

| # | Scenario | Covered by |
|---|---|---|
| 1 | Personal tool, the default | no settings |
| 2 | Fully open; optionally all connected | `see: everyone`; add `connectOnJoin: everyone` |
| 3 | Connected with the sharer, and can connect with others | `see: connections`, `connectOnJoin: inviter` |
| 4 | Join with no connections, connect inside | `see: connections` |
| 5 | Join unconnected, then ask the inviter | same as 4; the inviter is listed first |
| 6 | Roommates, and a friend with their own roommates | `see: group`, `connectOnJoin: everyone` |
| 7 | Connecting on join is the developer's choice | `connectOnJoin`, off by default |
| 8 | Leaving is the developer's choice | `onLeave` on each collection |

## What happens to what's built

| Today | Proposal |
|---|---|
| `"sharing"` presets and `{ groups, connect, see, choose }` | **Remove.** `see` on each collection covers it, plus `people` for joining |
| `choose` (sharer or joiner picks who to connect with) | **Remove.** The join screen says what will happen, and you can disconnect |
| `access: private / shared / collect / readonly` | **Replace** with `see` + `change`: author+author, everyone+author, makers+author, everyone+makers |
| Spaces | **Rename** to groups in the SDK, API and docs. Database tables keep their names |
| All data in a "spaces" app belongs to a space | **Change.** Only `group` collections do |
| Owner and admin roles inside a space | **Remove.** The person who started the group can remove people |
| Connections per app | **Keep.** They become the only kind |
| Lineform-wide connections | **Remove** as a separate thing. The People page is built from your apps |
| Connection requests (one per pair of people) | **Change** to one per pair in each app |
| Adding someone puts them in immediately | **Change** to an invitation they accept |
| Every member can list all members | **Change** to the names table above |
| `people.connect`, `request`, `lineform.members()` | **Merge** into `ask` and `people.list()` / `usePeople()` |
| `people.open`, `pick`, `invite`, `accept`, `decline`, `disconnect` | **Keep** |
| Invite links, codes, approval | **Keep** |
| Server `ctx.data` sees everything | **Change**: `ctx.data` is the caller, `ctx.allData` is everything |
| Leaving keeps all data | **Change** to `onLeave` |

**Apps already live keep working.** Versions can't be edited, so the platform keeps reading the old settings and
translates them, including the old `ctx.data` and the old default of connecting everyone. New versions must use the new
settings, and the build error says what to write instead.

**Examples.** Ballot, Pantry and Picks need new settings. Pantry's whole server exists so that housemates can tick off
each other's items; `change: "viewers"` replaces it. Ballot's and Marquee's servers need `allData` where they work across
people.

## Build order, once agreed

| # | Work | Done when |
|---|---|---|
| 1 | `see` / `change` in the manifest, translation of old settings, access checks, refusing wider visibility | Every see × change pair is tested for each kind of person; old example versions behave as before |
| 2 | Groups per collection; group membership checked on every request | One app holds `group`, `author` and `everyone` data correctly; a removed person loses access at once |
| 3 | Joining: `people` settings, invitations to accept, who invited you, the generated explanation | Scenarios 1–7 pass end to end on web and iPhone |
| 4 | SDK and server names, names table, People pages | The three examples run on the new settings; Pantry has no server |
| 5 | Leaving: `onLeave`, 30-day erase, account deletion | Each rule is tested, including rejoining |
| 6 | Block and report | A blocked person can't be seen or reached in any app. Needed before apps between strangers or the App Store |
| 7 | Docs page, `templates/react/CLAUDE.md`, a new ADR replacing ADR-033 | An agent given only the template guide builds each app in "What you can make" |
