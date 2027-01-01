# Demos

Recordings of the real website, iPhone app and Mac app. Rob's site uses them on its Lineform page. Nothing in them is redrawn.

- `films/`: the recordings (mp4, no sound). `ios-` is the iPhone app, `web-` the website, `mac` the Mac app, `terminal` the command line helper, `review` the plugin's review cases, in Codex on a Mac and ChatGPT on the web and an iPhone
- `stills/`: one picture from each
- `record/`: the scripts that make them. `record/steps/` holds the taps for each iPhone film

The person is Mike Scrumplekin. Mike, the friends, and everything they saved are made up. The apps on show are in `examples/`.

`ios-apps` isn't its own recording: it's cut from `ios-dial` (4.35 to 10.9 seconds, then 18.4 to 20.8, holding the last picture of each a little longer), for
Lineform's landing page.

`ios-freezer`, `ios-share`, `ios-hub`, `web-versions` and `web-apps` were filmed for Lineform's landing page and demo, with the waiting cut out. Freezer is in
`examples/freezer`. `freezer.mjs` puts it on the recording server (`freezer.mjs draft` leaves version 2 as a draft, for `web-versions`) and removes Marquee there;
`food.mjs` puts the food back between takes. `ios-share` is two simulators filmed at once (`i-sa.txt` and `i-sb.txt`, with `U`, `O` and `WHO` set for
the second), side by side in the frames `frame.mjs` draws. `$DEMO_WORK` in the steps has to be filled in, because the tapping tool doesn't.

Two are cut for `/start`: `start-freezer` from `ios-freezer` (2.8 to 17.1 seconds, with 4.2 to 9.4 at 2.2 times the speed), and `codex-packing` from `review` (27.4 to 81.6).

## Filming again

The scripts were written for one Mac and aren't a finished tool. They read and write a work folder named by `DEMO_WORK`, and expect scripts in `$DEMO_WORK/rec` and films in `$DEMO_WORK/film`.

1. Run a separate copy of the API with its own data, so nobody's real data is touched: `wrangler dev --port 8798 --persist-to $DEMO_WORK/rec/state`, after applying the D1 migrations there.
2. `seed.mjs` makes the accounts, apps, versions and data. **It deletes every app Mike has on that server first.** It reads the made-up data from Rob's site (`src/lineform/data.js`). `dates.py` then spreads the dates out.
3. `web1.mjs`, `web2.mjs` and `duo.mjs` film the website, `term.mjs` the helper, and `mac.mjs` the Mac app.
4. `ifilm.sh <name> <steps file>` films the iPhone app in the Simulator. The simulator's id is written in the script. `hungry.py` undoes meals logged while filming, so the dog is hungry again. `taps/` is the small test project that does the tapping.

Marquee's `server/starter.json` is a real person's list. Film it only from a copy with that file emptied, as `seed.mjs` does.
