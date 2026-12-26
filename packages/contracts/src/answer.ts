// Files out of a chatbot's answer (ADR-040, "copy and paste"): our message asks for one code block with every file in it, each as
// FILE: path … END FILE. Chatbots often send a block per file instead, and copying one of those loses its name, so code that comes
// alone is recognized by what's in it.
import { sourcePathError } from "./source";

export type Answer = {
  files: Record<string, string>;
  /** The file the answer stopped in the middle of. It's never in `files`. */
  cutOff: string | null;
  /** Paths it used that an app can't have. */
  refused: string[];
  /** Code that came without a name. `placeLoose` says where it goes. */
  loose: string[];
};

const START = /^[\s>#*`/]*FILE:\s*[`*"]*([\w@./-]+?)[`*"]*\s*$/;
const END = /^[\s>#*`/]*END FILE[\s*`]*$/;
const FENCE = /^\s*(```|~~~)/;

/**
 * Where a file goes, for one that came with only its name: chatbots that make files to download drop the folders, and browsers add
 * " (1)". `known`: paths the app already has.
 */
export function placeFile(name: string, known: string[] = []): string {
  const clean = name.replace(/\\/g, "/").replace(/^\.?\/+/, "").replace(/ ?\(\d+\)(?=\.[a-z]+$)/, "");
  if (clean.includes("/")) return clean.match(/(?:^|\/)((?:src|server)\/.+|lineform\.json|index\.html)$/)?.[1] ?? clean;
  const same = known.filter((k) => k.split("/").pop() === clean);
  if (same.length === 1) return same[0]!;
  if (clean === "lineform.json" || clean === "index.html") return clean;
  return clean === "index.ts" || clean === "server.ts" ? "server/index.ts" : `src/${clean}`;
}

const PATH = /(?:^|[\s`*"'(:])((?:(?:src|server)\/[\w@./-]+\.(?:tsx?|jsx?|css|json))|lineform\.json|index\.html|[A-Z]\w*\.tsx|data\.ts|card\.tsx|main\.tsx)(?=$|[\s`*"'):,])/;

/** A comment that is a file's name, not one that mentions a file. */
const nameInComment = (comment: string) => (/^(?:FILE: *)?[\w@./-]+\.\w+$/i.test(comment) ? comment.match(PATH)?.[1] : undefined);

const isJson = (text: string) => {
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === "object" && v !== null && !Array.isArray(v);
  } catch {
    return false;
  }
};
const isCode = (text: string) => /^\s*(import\s.*["'];?|import \{|export\s|@import\s|@theme\b|<!doctype html)/im.test(text) || isJson(text);

const IMPORT = /(?:import|export)\s+(?:type\s+)?([^"';]*?)\s*from\s*["'](\.{1,2}\/[^"']+)["']|import\s*["'](\.{1,2}\/[^"']+)["']/g;

/** Files the app imports that aren't there, and the names it expects from them. */
export function missingImports(files: Record<string, string>): { path: string; names: string[] }[] {
  const missing = new Map<string, Set<string>>();
  for (const [from, text] of Object.entries(files)) {
    if (!/\.[tj]sx?$/.test(from)) continue;
    for (const [, what = "", a, b] of text.matchAll(IMPORT)) {
      const parts = from.split("/").slice(0, -1);
      for (const p of (a ?? b)!.split("/")) p === ".." ? parts.pop() : p !== "." && parts.push(p);
      const path = parts.join("/");
      const stem = path.replace(/\.[tj]sx?$/, "");
      if ([path, ...["ts", "tsx", "js", "jsx"].flatMap((x) => [`${stem}.${x}`, `${path}/index.${x}`])].some((p) => p in files)) continue;
      const name = path.split("/").pop()!;
      const full = /\.\w+$/.test(name) ? path : `${path}.${/^[A-Z]/.test(name) ? "tsx" : "ts"}`;
      const names = (what.match(/\{([^}]*)\}/)?.[1] ?? "").split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!).filter(Boolean);
      missing.set(full, new Set([...(missing.get(full) ?? []), ...names]));
    }
  }
  return [...missing].map(([path, names]) => ({ path, names: [...names] }));
}

function known(code: string): string | null {
  const first = code.trimStart().split("\n")[0]!.match(/^(?:\/\/|\/\*|<!--)\s*(.+?)\s*(?:\*\/|-->)?$/)?.[1];
  const named = first && nameInComment(first);
  if (named) return placeFile(named);
  if (isJson(code)) return "name" in (JSON.parse(code) as object) ? "lineform.json" : null;
  if (/^\s*<!doctype html/i.test(code)) return "index.html";
  if (/createRoot\(/.test(code)) return "src/main.tsx";
  if (/from\s*["']@lineform\/server["']/.test(code)) return "server/index.ts";
  if (/from\s*["']@lineform\/card["']/.test(code)) return "src/card.tsx";
  if (/export\s+(default\s+)?function\s+App\b|export\s+const\s+App\b|export\s+default\s+App\b/.test(code)) return "src/App.tsx";
  if (/^\s*(@import|@theme|:root|body\s*\{)/m.test(code) && !/^\s*(import|export)\s/m.test(code)) return "src/index.css";
  return null;
}

/** Works out where code without a name goes: by what's in it, or by which missing file has the names it exports. */
export function placeLoose(loose: string[], files: Record<string, string>): { files: Record<string, string>; loose: string[] } {
  const all = { ...files };
  let left: string[] = [];
  for (const code of loose) {
    const path = known(code);
    if (path && !sourcePathError(path)) all[path] = code;
    else left.push(code);
  }
  for (let again = true; again; ) {
    again = false;
    for (const code of left) {
      const exports = new Set([...code.matchAll(/export\s+(?:async\s+)?(?:const|let|function|class|type|interface)\s+(\w+)/g)].map((m) => m[1]!));
      const wanted = missingImports(all);
      const match = wanted.find((w) => w.names.length && w.names.every((n) => exports.has(n))) ?? wanted.find((w) => w.names.some((n) => exports.has(n)));
      const only = wanted.length === 1 && left.length === 1 && "src/App.tsx" in all ? wanted[0] : undefined;
      const to = match ?? only;
      if (!to) continue;
      all[to.path.endsWith(".ts") && /<\/|\/>/.test(code) ? `${to.path}x` : to.path] = code;
      left = left.filter((c) => c !== code);
      again = true;
      break;
    }
  }
  return { files: all, loose: left };
}

/** Code blocks with their file named just above, on the opening line, or in a first-line comment: what chatbots do unasked. */
function namedBlocks(text: string): Answer {
  const answer: Answer = { files: {}, cutOff: null, refused: [], loose: [] };
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i]!.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!open) continue;
    let end = i + 1;
    while (end < lines.length && lines[end]!.trim() !== open[1]) end++;
    const above = lines.slice(Math.max(0, i - 3), i).reverse().find((l) => l.trim()) ?? "";
    const comment = lines[i + 1]?.match(/^\s*(?:\/\/|\/\*|<!--)\s*(.+?)\s*(?:\*\/|-->)?$/)?.[1] ?? "";
    const named = open[2]!.match(PATH)?.[1] ?? nameInComment(comment) ?? above.match(PATH)?.[1];
    const body = lines.slice(i + 1, end).join("\n");
    if (named) {
      const path = placeFile(named);
      if (end >= lines.length) answer.cutOff = path;
      else if (sourcePathError(path)) answer.refused.push(path);
      else answer.files[path] = body.replace(/\s*$/, "\n");
    } else if (end < lines.length && isCode(body)) answer.loose.push(body.replace(/\s*$/, "\n"));
    i = end;
  }
  return answer;
}

export function parseAnswer(text: string): Answer {
  const files: Answer["files"] = {};
  const refused: string[] = [];
  let cutOff: string | null = null;
  let current: { path: string; lines: string[] } | null = null;

  const finish = (how: "marked" | "next" | "end") => {
    if (!current) return;
    const { path, lines } = current;
    current = null;
    const first = lines.findIndex((l) => l.trim());
    const fenced = first >= 0 && FENCE.test(lines[first]!);
    const close = fenced ? lines.reduce((last, l, i) => (i > first && FENCE.test(l) ? i : last), -1) : -1;
    // Without END FILE at the very end, only a closed code block shows the file is whole.
    if (how === "end" && close < 0) return void (cutOff = path);
    if (sourcePathError(path)) return void refused.push(path);
    const body = fenced ? lines.slice(first + 1, close < 0 ? undefined : close) : lines;
    files[path] = body.join("\n").replace(/^\n+/, "").replace(/\s*$/, "\n");
  };

  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const start = line.match(START);
    if (start) {
      finish("next");
      current = { path: start[1]!.replace(/^\.?\//, ""), lines: [] };
    } else if (END.test(line)) finish("marked");
    else (current as { lines: string[] } | null)?.lines.push(line);
  }
  finish("end");
  if (!Object.keys(files).length && !cutOff && !refused.length) {
    const answer = namedBlocks(text.replace(/\r\n/g, "\n"));
    // One file, copied with its own copy button: no name, no fences.
    if (!Object.keys(answer.files).length && !answer.cutOff && !answer.loose.length && isCode(text)) answer.loose.push(text.replace(/\r\n/g, "\n").trim() + "\n");
    return answer;
  }
  return { files, cutOff, refused, loose: [] };
}
