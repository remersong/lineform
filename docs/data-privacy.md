# Privacy in shared apps

Status: planned, not built (2026-12-26). It needs an ADR when it's built.

## The problem
An app shows `private` items only to the person who added them, but the app's owner and admins can read them. The privacy page says so.
People won't expect it.

What makes that possible today:
- The data viewer, the data download and the `query_data` tool for AI show owners and admins everything.
- Who can read an item is worked out from the live version's lineform.json each time. An update that changes a collection from `private` to
  `shared` or `collect` shows everyone's old items straight away.
- An app's server reads every item, and can print them to the log.

## What to build
1. **Owners don't see other people's private items.** The viewer, download and `query_data` give counts and sizes for `private` collections,
   plus the owner's own items. The same goes for `sent` items the owner isn't part of. Each person can download their own (B6 in `docs/backends.md`).
2. **Old items keep their privacy.** Each item remembers the access it was saved under. If an update opens a collection up, older items stay
   as they were until their author agrees.
3. **Servers ask first.** An app's server can read private items only in collections that lineform.json says it reads. We refuse the rest, so
   nothing depends on spotting it in the code. Members see it in plain words.
4. **Apps can choose owner access,** for a coach or a club organizer. `collect` already works this way. The join screen says "Sam can read
   what you add here."
5. **No emergency access** in the product. If we ever add one, it's logged and the person is told.

Build 1 to 3 together: without 3, an owner can still read private items through the server.

## What we can promise
"Owners can't browse your private entries, and we'll tell you if an app changes who can see them." Not "owners can never see them": they
control the code, and an update could copy what someone types somewhere the owner can read. Whoever runs Lineform can also reach the database.

The privacy page changes when this ships, not before.

## Not doing
End-to-end encryption by default. Servers couldn't use the data, losing an account would lose it, and the owner's code could still read
what it decrypts. It could be an option later, for things like journals.

## To decide
- Backups: an owner's download would no longer hold everything in the app, and we tell people to download it before deleting their account.
- Items already saved: treat them as private under today's rules, or tell people first.
