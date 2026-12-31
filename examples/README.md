# Examples

Real apps built on Lineform, used to check platform changes. They get `@lineform/sdk` through the workspace. Create one from this
folder with `../packages/cli/bin/lineform.mjs create "Name"`, and add it here.

The short examples that AI tools read are somewhere else: `templates/examples`.

## Finished apps
The ones to show people. The recordings in `demos/` are of these.

| App | What it is | What it uses |
|---|---|---|
| `freezer` | What's in a household's freezer | Shared items anyone can change, counts |
| `good-dog` | One dog, looked after by everyone in the house | Shared items, members' names |
| `pedalboard` | Where every knob goes, for each song | Private items |
| `window-seat` | Which side of the plane gets the sunset | Private items, other sites |
| `et-tu` | Where to get a good Caesar wrap | Shared and private items, location, a service with a key |
| `marquee` | What you're watching | Private items, a server, other sites |

Marquee's `server/starter.json` is a real person's list. Don't show it in recordings or screenshots.

## Smaller apps
Each is here for something the others don't cover.

| App | What it is | What it checks |
|---|---|---|
| `ballot` | Secret votes | A server that keeps something private (`docs/backends.md`) |
| `last-time` | When you last did something | Live library cards |
| `liquor-finder` | Shops near you | Location, other sites |
| `meds` | Did I take it today? | Reminders, with Done on the lock screen (`docs/ios.md`) |
| `nudge` | Poke your people | Members, reactions |
| `pantry` | A shopping list | Sharing in separate groups |
| `restock` | Supplies for a rental; cleaners mark what's low from a link, without an account | Guests, with a PIN each (ADR-047) |
| `picks` | Things you recommend | Sharing between people who connect |
| `feel-test` | Not an app: experiments in how native an app can feel | Touch, sheets, haptics |
