# Privacy in apps

Status: **built** (ADR-053, which has the decisions). This is what we can say to people, and what we can't.

| | |
|---|---|
| Making someone an app | Give them their own copy (a link on the app's page). You aren't in it, can't see what they add, and aren't told they took it |
| Making an app for friends or a team | You see what the app shows any member. Private items are only counted, and people are "Someone" until they share their name |
| Changing an app later | Older items keep the rule they were saved under. If a version shows more, each person is asked before it opens |
| The app's server | Reads others' private items only if lineform.json says `serverReads`, and people are told |
| Getting out | Anyone can download what they added. Being removed works at once |
| Looking over their shoulder | Everyone in an app can see what the people who run it did |

## What we can't promise
- The maker writes the code. An app that shares things, has a server or connects to other sites could pass on what someone types into it.
  Only an app that can do none of those says "Only you can see what you add".
- Whoever runs Lineform can reach the database, and moderators see a copy of what's reported.
- A page can make the browser look up a site's name, which can carry a few characters (`docs/security.md`).
- `collect` items are seen by the people who run the app. That's what it's for, and the join screen says so.

## Not doing
End-to-end encryption by default. Servers couldn't use the data, losing an account would lose it, and the app's code could still pass on what it
decrypts. It could be an option later, for things like journals.
