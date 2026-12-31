# People and sharing

Status: **built** (2026-12-26, ADR-034 to ADR-038). It replaces the first version (ADR-033, kept in `docs/old/people/people-adr-033.md`).

Part 1 is the model. Part 2 is the developer guide. Part 3 tests it against real apps, including ones that don't fit.
Part 4 is what became of the older names, and what's left.

---

# Part 1: The model

**The system provides; it never takes away.** Lineform owns and manages the state of people's connections and groups,
and apps can read and change it. Using it is optional, at three levels:

1. **Connections and sharing:** the settings below.
2. **Just the connections:** the app reads them (`ctx.people.connections`) and applies its own rules.
3. **Just the accounts:** the app builds its own system, with `private` data and its server deciding who gets what.

Nothing in this design may make levels 2 or 3 harder. A setting that doesn't fit an app is a reason to write some server
code, never a reason the app can't be made.

A developer answers up to three questions. Lineform does the rest: accounts, invites, requests, groups, people screens
and checking every read and write.

| Question | Where it's answered | If you don't answer |
|---|---|---|
| 1. Who are people to each other in this app? | `"sharing"`, once per app | `everyone` |
| 2. Who sees this data? | `"access"`, once per collection | you must pick one |
| 3. Who can change it? | `"edit"`, once per collection | whoever added it |

## 1. Who people are to each other

| `sharing` | `shared` data is seen by | When you share the app |
|---|---|---|
| `everyone` | everyone who has the app | They're in, and see what everyone sees |
| `groups` | the people in your group | You choose: *join my group* or *start your own* |
| `connections` | people you're connected with in this app | You're connected with them, unless either of you turns that off |

`connections` is not about Lineform friends: being friends shows nobody your data (see Friends and profiles).

**Guests** aren't part of this. They're people without an account who open a link, and see and change only what a collection's `"guests"` opens to them
(ADR-047, `docs/sdk.md`). They aren't members, and members' lists don't show them.

A personal app needs no fourth kind. If all its data is private, everyone who has it gets their own empty copy.

## 2. Who sees data

| | Who sees it | Example |
|---|---|---|
| `private` | only you, not even whoever runs the app (ADR-053) | a journal entry |
| `shared` | everyone, your group or your connections, depending on `sharing` | a chore, a photo |
| `sent` | you and the people you send it to | a direct message |
| `on` another item | whoever can see that item | a comment on a photo |

Most apps need only the first two. Two more exist for the people who run an app or a group: `readonly` (they post,
others read) and `collect` (others submit, only they see everything).

## 3. Who can change data

**You can change what you added.** To let others change it too, like ticking off a housemate's chore, set
`"edit": "anyone"`. "Anyone" means anyone who can see it. Nobody can change what they can't see.

## How people get connected

**Connected** is the developer's word, and it's what the SDK returns. People using an app never see it: Lineform's screens
say *Share*, *Sharing with Sam* and *Stop sharing*. "Friend" there always means a Lineform friend.

Connections matter only in `connections` apps. In the others, having the app or being in the group is enough.

| Way | What happens | Status |
|---|---|---|
| **Sharing the app** | The share screen has a *Share with each other* switch, on by default. The person joining sees it too and can turn it off. | built |
| **Asking inside the app** | You come across someone (say, a comment on a photo you can see) and ask. They accept or decline. | built |
| **Your link or QR code** | Show it to someone in person. If they have the app, it connects you. If they don't, it gets them the app first. | built |
| **Suggestions** | "3 people in common". You still ask, and they still accept. Off unless the developer turns it on. | built |
| **The app introduces you** | The app's own server connects two people, such as a match in a game. | built |

Four rules always hold:

- **Both people agree.** The exception is an app that introduces people. Lineform tells them both when it happens, and either
  can undo it.
- **Connections don't pass along.** You share with Joe and Joe shares with Eva. You and Eva aren't connected.
- **They count in one app only.** Connecting in a photo app shows nobody your data in a book app.
- **Either person can disconnect** at any time, with *Stop sharing* in Lineform's people screen or in the app's own. Shared things stop being visible at once, both ways.

## Who people can find

Nobody can browse strangers unless the developer says so. In a `connections` app you see your connections, requests, and whoever is
behind something you can already see. `"findPeople"` in `lineform.json` adds more:

| `findPeople` | Who else you see |
|---|---|
| left out (`"none"`) | nobody |
| `"suggestions"` | people your connections are connected with, and how many you have in common (not who) |
| `"everyone"` | everyone in the app |

You can only ask to connect with people you can find. `everyone` apps list everyone, and can turn that off with `"none"`. A
group always shows its people.

## Blocking and reporting

Both are on every person in Lineform's people screen, in every app.

- **One block covers all of Lineform.** You're disconnected everywhere, and neither of you sees what the other shares, or
  can find, ask, add or message the other. The database query leaves it out, so an app can't forget to. The other person
  isn't told.
- **Groups are the exception.** What a group shares stays visible to everyone in it. To get away from someone there, leave
  the group or remove them.
- **Reports go to the app's owner and admins,** without your name and with a copy of the item. They can remove the item,
  remove the person (links won't let them back in) or dismiss it. Lineform sees every report too, and is the only one to see
  a report about the people running the app.

## Being invited to an app

Inviting someone by email, or picking a friend, sends an invitation. They see it on Home, Apps and People (the library on
iPhone) with who sent it, and get the app once they accept. In a `connections` app they can accept without connecting. Opening a
link or typing a code is already a yes, and so is asking a friend for an app.

Anyone can remove an app from their apps, except its owner, who can only delete it. That ends their groups and connections in
it; what they added stays. After declining or leaving, they can be invited again.

**Deleting your account** (Account, on the web or iPhone) deletes the apps you own for everyone in them, and what you added in other
apps. Lineform offers a copy of your apps first and keeps none itself.

## Friends and profiles

Friends are for all of Lineform, with or without an app in common. You add someone with your link or QR code, or by asking a
person you share an app with, and both of you agree. There's no search. People you've shared an app with are suggested.
Anyone without a name is asked for one when they sign in. There are no usernames.

**Being friends shows nobody your data.** In a `connections` app you still connect there, but a friend who shows the app on their
profile is listed first in Lineform's people screen, so asking takes one tap. Apps don't learn who your friends are.

| Your profile | Who sees it |
|---|---|
| Name and picture | friends, people who can find you in an app, and whoever you ask |
| A line about you, and the apps you show | friends |

**Which apps show:**

- *You* choose all or none, and can differ for any app. Nothing shows until you've chosen.
- *The app's owner and admins* can keep it off everyone's profile (app page, "Show on people's profiles").

From a friend's profile you can open an app you both have, or ask them for one you don't. They get a request, and share it if
the app lets them.

---

# Part 2: Developer guide

## Pick your starting point

| You're making | `sharing` | Main data |
|---|---|---|
| A journal, tracker or tool | leave out | `private` |
| A poll, a club board, a feed for five friends | `everyone` | `shared` |
| Something for a household, team or trip | `groups` | `shared`, often with `"edit": "anyone"` |
| A social app where people choose who sees their things | `connections` | `shared`, plus `on` for comments |
| Messaging | `connections` | `sent`, plus `on` for messages |

You never write sign-in, invites, friend requests, membership tables or permission checks. Queries return only what the
person may see, so there is nothing to filter.

## Example: a roommate app (`groups`)

```jsonc
// lineform.json
{
  "name": "Turns",
  "sharing": "groups",
  "collections": {
    "chores": { "access": "shared", "edit": "anyone" },
    "notes":  { "access": "private" }
  }
}
```
```tsx
const { data: chores } = useQuery("chores");                          // this group's chores, live

await lineform.data.insert("chores", { name: "Dishes", done: false });  // goes to the current group
await lineform.data.update("chores", chore.id, { done: true });         // works on anyone's chore
await lineform.people.invite();                                         // Lineform's share screen
```
Your friend's flat uses the same app and neither flat ever sees the other. No code is needed for that.

## Example: a mini Instagram (`connections`)

```jsonc
{
  "name": "Snaps",
  "sharing": "connections",
  "collections": {
    "photos":   { "access": "shared" },
    "comments": { "on": "photos" },
    "likes":    { "on": "photos" }
  }
}
```
```tsx
const { data: feed } = useQuery("photos");              // yours and your connections', newest first
const { data: comments } = useQuery("comments", { where: { on: photo.id } });

await lineform.data.insert("photos", { caption: "Lake day" });
await lineform.data.insert("comments", { text: "Jealous" }, { on: photo.id });
await lineform.people.open();                             // who you share with, requests, add people
```
If Joe is connected with you and Eva, you both see all the comments on his photo, even though you and Eva aren't
connected. Eva's other connections see neither the photo nor her comment.

## Example: messaging (`connections`)

```jsonc
{
  "name": "Notes to Friends",
  "sharing": "connections",
  "collections": {
    "chats":    { "access": "sent" },
    "messages": { "on": "chats" }
  }
}
```
```tsx
const people = await lineform.people.pick({ title: "New chat" });
const chat = await lineform.data.insert("chats", { title: "Lake trip" }, { to: people.map((p) => p.id) });
await lineform.data.insert("messages", { text: "Who's driving?" }, { on: chat.id });
```
One person or ten, it's the same code. Add these two collections to Snaps and it has direct messages.

## Example: a voting app (`everyone`)

```jsonc
{
  "name": "Ballot",
  "collections": {
    "polls": { "access": "shared" },
    "votes": { "on": "polls" }        // use "private", and count on the server, for a secret ballot
  }
}
```
It works the same for five friends or for everyone with the link.

## Reference: `lineform.json`

**`sharing`**: `"everyone"` (default), `"groups"` or `"connections"`.

**Each collection** has either `access` or `on`:

| Setting | Values |
|---|---|
| `access` | `private`, `shared`, `sent`, `readonly`, `collect` |
| `on` | the name of the collection its items belong to |
| `edit` | leave out (whoever added it) or `"anyone"` (anyone who can see it). Not for `private`, `readonly` or `collect` |

### Exactly who can do what

*The person in charge* means the app's owner and admins. In a `groups` app it means the owner and admins of that group.

| Collection | See | Add | Change and delete |
|---|---|---|---|
| `private` | the author | anyone | the author |
| `shared` in `everyone` and `groups` | everyone, or the group | anyone there | the author and the person in charge |
| `shared` in `connections` | the author and their connections | anyone | the author |
| `sent` | the author and who it was sent to | anyone | the author |
| `on` | whoever sees the parent item | whoever sees the parent item | the author. The parent's author can also delete it |
| `shared`, `sent` or `on` with `"edit": "anyone"` | as above | as above | anyone who can see it |
| `readonly` | everyone, or the group | the person in charge | the person in charge |
| `collect` | the author and the person in charge | anyone | the author and the person in charge |

So a coach posting a schedule that a team can only read is a `groups` app with a `readonly` collection.

### Details of `sent` and `on`

- **Who you can send to:** your connections in a `connections` app, your group in a `groups` app, anyone in an `everyone` app.
- **Changing who it's sent to:** the author passes a new list, `update("chats", id, {}, { to: [...] })`. New people see
  earlier messages. Anyone can remove themselves.
- **Disconnecting** doesn't take back what was sent. You can't send that person anything new, but a chat you're both in
  stays open until one of you leaves it.
- **`on` can chain:** reactions on messages on chats. The first item decides who sees them all.
- **Deleting an item** deletes everything on it.

## Reference: people

There are three ways to show people, from least work to most control:

1. **Lineform's screen:** `lineform.people.open()`.
2. **Lineform's screen in your words:** `lineform.people.open({ title: "Your circle", message: "…" })`.
3. **Your own screen**, using the calls below. Lineform shows a short notice when a connection changes.

```ts
const members = useMembers();              // id, name, role, isYou, picture (an address or null), and connection:
                                           // "you" | "connected" | "requested" | "incoming" | "none"
await lineform.people.request(id);           // ask to connect
await lineform.people.accept(id);
await lineform.people.decline(id);
await lineform.people.disconnect(id);

await lineform.people.invite();              // the share screen
await lineform.people.pick({ title });       // choose people: "Assign to", "Send to"
await lineform.people.report(id, { collection: "photos", id: photo.id });   // report or block; the item is optional
```

## Reference: groups

Opening a `groups` app without an invite to a group starts one for you, so the app works alone. You can be in several
and look at one at a time. All data belongs to the current group, including `private` data.

```ts
lineform.group;                              // { id, name }
await lineform.groups.list();
await lineform.groups.create("Our flat");
await lineform.groups.open(id);              // the app reloads in that group
```

## Reference: server code

Most apps need no server for any of this. If yours has one, `ctx.data` sees **everything** in the app, or in the
caller's group. When returning data to a person, use their view:

```ts
ctx.data.as(ctx.user.id).query("messages")   // only what this person may see
ctx.data.query("votes")                      // everything: for totals and checks
```
For your own rules, the server also has `ctx.groups`, `ctx.invites` (codes, limits, approval) and `ctx.people.connect`. `ctx.people.blocked(id)`
lists who to keep apart from someone, which your own rules have to do themselves.

## Leaving

This stays as it is today. What you added stays when you leave. When the last person leaves a group, its data is
deleted. Letting developers choose can come later.

---

# Part 3: Does it fit?

| App | How |
|---|---|
| Journal | all `private` |
| Social app for five friends; public polls | `everyone` + `shared` |
| Roommates, and a friend's roommates | `groups` + `shared` + `"edit": "anyone"` |
| Messaging, with group chats | `connections` + `sent` + `on` |
| Mini Instagram | `connections` + `shared` + `on` |
| Mini Twitter: anyone can follow anyone | `everyone` + `shared`. Who you follow is `private` data that picks your feed |
| Marketplace with buyer and seller chats | `everyone` + `shared` + `sent` |
| Documents shared with chosen people | `sent` + `"edit": "anyone"` |
| Homework only the teacher sees | `groups` + `collect` |
| Secret Santa, card games, sealed bids | `private`, and the server reveals things at the right time |

## What the settings don't cover

All three can be built today with `private` data and the app's own server. Public and private accounts were tested
this way on 2026-12-26 (the code is on the Docs page).

1. **Each person or post chooses its own audience.** Instagram with public *and* private accounts, or a post marked
   "everyone" or "just friends". An app has one meaning of `shared`.
2. **Two kinds in one app.** A household's chore list plus a feed for the whole street.
3. **Different rights on the same item.** Joe can edit this document and Eva can only read it.

The first is the most likely to come up. The natural fix is letting a post choose between audiences the app allows. It
can be added later without changing anything above, so it should wait until a real app needs it.

## Limits outside this design

These affect the social examples however sharing works:

- **Photos can't be stored yet.** An app can pick a photo, but there is nowhere on Lineform to keep it. Mini Instagram
  needs file storage, which is on the roadmap and needs Cloudflare's paid plan as currently planned.
- **An app holds 10,000 items in total.** That's fine among friends, but a busy chat or public app would reach it.

---

# Part 4: Older names, and what's left

Versions already live keep working, and so does new source with the old names. The build warns and says what to write.

| Before | Now |
|---|---|
| `together`, `spaces`, `circles` | `everyone`, `groups`, `connections`. The old names mean exactly the same |
| `"sharing": "friends"` | `"connections"`, exactly the same. "Friends" are only the Lineform kind now |
| `pick({ include: "connections" })` | `pick({ include: "friends" })`, exactly the same |
| `community`, `pairs`, `solo`, the `sharing` object, `choose` | Still read, with a warning. Not in the guides |
| Joining a `together` app connected everyone in it on Lineform | Only with whoever shared it |
| Joining a `circles` app always connected you with the sharer | *Share with each other*, which either person can turn off |
| Adding someone to a `circles` app directly connected you | It sends an invitation, and accepting connects you unless either of you turns that off |
| App admins could change anyone's `shared` items | They can't, in `connections` apps |
| A request to connect counted everywhere | It counts in the app it was made in |
| `lineform.space(s)`, `ctx.space(s)` | `lineform.group(s)`, `ctx.group(s)`. The old names still work, and the database, HTTP API and bridge keep theirs |


## Left to build

Nothing the model needs. Push notifications (a request, an introduction, a report) would help, and don't exist yet.
