// The page `lineform preview` serves: the app in a phone-sized frame, the shell side of its bridge, and any errors where
// both people and AI tools looking at the page can read them. Bundled into the helper as text (build-helper.mjs).
import type { InitPayload } from "@lineform/bridge";
import { hostBridge, type Token } from "@lineform/shell-kit";

type State = {
  buildId: number;
  errors: string[] | null;
  warnings: string[];
  apiUrl: string;
  device: string[];
  hasServer: boolean;
  user: InitPayload["user"];
  app: InitPayload["app"];
};

const $ = (id: string) => document.getElementById(id)!;
// A header other sites can't send without permission, so only this page can ask the helper for anything.
const ask = async <T>(path: string, body?: unknown) => {
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers: { "X-Lineform": "1" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
};

let stop: (() => void) | undefined;
let shown = 0;
let shownErrors = "";

function problem(title: string, lines: string[]) {
  $("problem").hidden = false;
  $("problem-title").textContent = title;
  $("problem-text").textContent = lines.join("\n");
}

async function show() {
  const state = await ask<State>("/state");
  $("name").textContent = state.app.name;
  document.title = `${state.app.name} (preview)`;
  $("note").textContent = state.hasServer ? "Test data. The app's server code doesn't run here; save a draft to try it." : "Test data";
  if (state.errors) return void (shownErrors !== state.errors.join() && ((shownErrors = state.errors.join()), problem(shown ? "Doesn't build. Showing the last version that did." : "Doesn't build", state.errors)));
  if (state.buildId === shown && !shownErrors) return;
  $("problem").hidden = true;
  shownErrors = "";
  if (state.buildId === shown) return;
  shown = state.buildId;
  const token = await ask<Token>("/token", {});
  stop?.();
  const old = $("frame") as HTMLIFrameElement;
  const iframe = old.cloneNode() as HTMLIFrameElement;
  stop = hostBridge({
    iframe,
    apiUrl: state.apiUrl,
    token,
    refreshToken: () => ask<Token>("/token", {}),
    user: state.user,
    app: state.app,
    device: state.device,
    onAppError: (message) => (problem("The app hit an error", [message]), void ask("/log", { level: "error", text: message })),
    onConsole: (level, text) => void ask("/log", { level, text }),
  });
  iframe.src = `/app/index.html?b=${state.buildId}`;
  old.replaceWith(iframe);
  // An app that never draws gives no error of its own.
  const build = shown;
  setTimeout(() => {
    if (build !== shown || !$("problem").hidden || iframe.contentDocument?.getElementById("root")?.childElementCount) return;
    problem("The app hasn't shown anything", ["It loaded, but drew nothing for 6 seconds and reported no error. Check what src/main.tsx and App draw first."]);
  }, 6000);
}

// Asks again rather than holding a connection open: browsers that AI tools drive wait for a page's requests to finish, and one
// that never does looks like a page that never loads.
let gone = false;
async function refresh() {
  try {
    await show();
    if (gone) location.reload();
  } catch (e) {
    gone = e instanceof TypeError; // no answer at all
    problem(gone ? "The preview stopped" : "The preview couldn't start", [gone ? "Start it again with: node lineform.mjs preview" : (e as Error).message]);
  }
  setTimeout(refresh, 1200);
}
if (location.search === "?bare") document.body.classList.add("bare"); // just the app, for pictures
void refresh();
