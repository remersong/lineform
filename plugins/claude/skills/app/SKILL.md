---
name: app
description: Make a Lineform app, or change one. Lineform runs small apps on phones and the web, with the database, sign-in and sharing already there. Use when someone mentions Lineform, is in a folder with a lineform.json, or asks for a small app for themselves, their household or friends and isn't working on a project of their own.
argument-hint: what the app should do
allowed-tools: Bash(node --version) Bash(node "${CLAUDE_PLUGIN_ROOT}/lineform.mjs" login) Bash(node "${CLAUDE_PLUGIN_ROOT}/lineform.mjs" apps) Bash(node "${CLAUDE_PLUGIN_ROOT}/lineform.mjs" new *) Bash(node "${CLAUDE_PLUGIN_ROOT}/lineform.mjs" open *) Bash(node lineform.mjs check *) Bash(node lineform.mjs look *) Bash(node lineform.mjs preview *) Bash(node lineform.mjs save *) Bash(node lineform.mjs logs *) Bash(node lineform.mjs versions *)
---

# Make or change a Lineform app

What they asked for: $ARGUMENTS

The person may not write code, so run the commands for them. Run each one by itself, as written here: they're already allowed that way.

If this folder has a `lineform.json` and a `lineform.mjs`, it's an app. Go to step 4.

1. The helper needs Node 18 or newer: `node --version`. If it's missing or older, offer to help them install the LTS version from https://nodejs.org. If they'd rather
   not, Claude chat can make apps with nothing installed: https://lineform.remersong.workers.dev/start/mcp
2. Sign in. A browser window opens for the person, and this waits for them, up to 5 minutes. It says so if they're already signed in:
   ```
   node "${CLAUDE_PLUGIN_ROOT}/lineform.mjs" login
   ```
3. If they haven't said what the app should do, ask. Then make it, with a short name:
   ```
   node "${CLAUDE_PLUGIN_ROOT}/lineform.mjs" new "App name"
   ```
   To change an app they already have, find its short name with `apps`, then get it with `open <short name>`, both run the same way.
   Either one says which folder the app is in. It's the person's to keep, so tell them where it is.
4. In the app's folder, read `AGENTS.md`. It says how to build the app and has the commands to check it, look at it, save it and make it live. From here on, `cd` to that
   folder once and run `node lineform.mjs …` there. Read, search and change the files with your file tools: the person has to approve most other shell commands.
