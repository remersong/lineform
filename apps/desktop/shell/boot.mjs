// What's inside Lineform.app. It never changes, so the app's signature stays valid: the app itself (src/) lives in Application
// Support and updates from the site. Opens the newest version, or the one before it if that one can't start.
import { app, dialog } from "electron";
import { pathToFileURL } from "node:url";
import { installed, ORIGIN, update } from "./update.mjs";

process.env.LINEFORM_ORIGIN = ORIGIN;
let failure;
if (!installed().length) await update().catch((e) => (failure = e));
let opened = false;
for (const { main } of installed()) {
  try {
    await import(pathToFileURL(main).href);
    opened = true;
    break;
  } catch (e) {
    failure = e;
    console.error(e);
  }
}
if (!opened) {
  app.whenReady().then(() => {
    dialog.showErrorBox("Lineform couldn't open", `${failure?.message ?? "Something is missing."}\n\nCheck your connection and open it again, or install it again from ${ORIGIN}/download/mac`);
    app.exit(1);
  });
} else {
  const check = () => update().then((r) => (r.changed || r.reinstall) && app.emit("lineform-update", r), () => {}); // offline: next time
  setTimeout(check, 3000);
  setInterval(check, 4 * 60 * 60 * 1000);
}
