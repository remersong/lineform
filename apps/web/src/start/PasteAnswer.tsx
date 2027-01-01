// The copy-and-paste path's middle: paste what the chatbot answered; get either a draft or the next message to send it.
import { LOCK_FILE, missingImports, parseAnswer, placeFile, placeLoose, sourcePathError, validateSource } from "@lineform/contracts";
import { useRef, useState } from "react";
import { api, type App } from "../api";
import { buildInWorker, findProblems, uploadBuild } from "../build/client";
import { fromDrop, fromInput, readUpload } from "../code-transfer";
import { Notice } from "../components";
import { continueMessage, fixMessage, missingMessage, noCodeMessage, PASTE_BASE, problemsMessage } from "./messages";
import { inputClass, Message, primary, secondary } from "./parts";

type Outcome = { text: string; reply?: string; /** Saves what was built anyway. */ keep?: () => void } | null;

/** A chatbot loses track of larger apps; past this, tools that keep the files do better. */
const LARGE = 60_000;

export function PasteAnswer({ app, onSaved, message }: { app: App | null; onSaved: (appId: string) => void; message: string }) {
  const [text, setText] = useState("");
  const [got, setGot] = useState<Record<string, string>>({}); // whole files so far, across answers, until they're saved
  const [loose, setLoose] = useState<string[]>([]); // code whose file isn't known yet
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [size, setSize] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const base = useRef<{ appId: string | null; id?: string; files: Record<string, string> } | null>(null);

  /** What the answer's files go on top of: the app's newest version, or the few files every app needs. */
  async function start() {
    if (base.current && base.current.appId === (app?.id ?? null)) return base.current;
    if (app) {
      const newest = (await api.deployments(app.id))[0];
      if (newest) return (base.current = { appId: app.id, id: newest.id, files: (await api.source(newest.id)).files });
    }
    const { files } = await api.template();
    return (base.current = { appId: app?.id ?? null, files: Object.fromEntries(PASTE_BASE.map((p) => [p, files[p]!])) });
  }

  async function add() {
    const answer = parseAnswer(text);
    if (!Object.keys(answer.files).length && !answer.cutOff && !answer.loose.length)
      return setOutcome({ text: "There's no code in that. Copy the chatbot's whole answer, or each block of code it wrote.", reply: noCodeMessage });
    try {
      // Placed against the whole app, so a file that comes alone is matched to what the others import.
      const from = await start();
      const before = { ...from.files, ...got, ...answer.files };
      const placed = placeLoose([...loose, ...answer.loose], before);
      const files = { ...got, ...Object.fromEntries(Object.entries(placed.files).filter(([p, t]) => p in got || from.files[p] !== t)) };
      setGot(files);
      setLoose(placed.loose);
      setText("");
      if (answer.cutOff) return setOutcome({ text: `The answer stops in the middle of ${answer.cutOff}. The files before it are kept.`, reply: continueMessage(answer.cutOff) });
      await build(files, placed.loose);
    } catch (e) {
      setOutcome({ text: (e as Error).message });
    }
  }

  /** Files the chatbot made, or a zip of them. A text file is read like a pasted answer. */
  async function addFiles(entries: { path: string; file: File }[]) {
    setOutcome(null);
    try {
      const from = await start();
      const files = { ...got };
      const skipped: string[] = [];
      const zips = entries.filter((e) => /\.zip$/i.test(e.path));
      for (const z of zips) Object.assign(files, (await readUpload([z])).files);
      for (const { path, file } of entries.filter((e) => !zips.includes(e))) {
        const content = await file.text();
        if (/\.(md|txt)$/i.test(path)) Object.assign(files, parseAnswer(content).files);
        else {
          const place = placeFile(path, Object.keys(from.files));
          if (sourcePathError(place)) skipped.push(path);
          else files[place] = content;
        }
      }
      if (!Object.keys(files).length) return setOutcome({ text: `There's nothing here an app can use${skipped.length ? ` (${skipped.join(", ")})` : ""}. Add the files the chatbot made, like lineform.json and App.tsx.` });
      setGot(files);
      await build(files);
    } catch (e) {
      setOutcome({ text: (e as Error).message });
    }
  }

  async function build(files: Record<string, string>, unplaced: string[] = loose) {
    setBusy("Building");
    setOutcome(null);
    try {
      const from = await start();
      const all = { ...from.files, ...files };
      const missing = [...new Set([...["lineform.json", "src/App.tsx"].filter((p) => !(p in all)), ...missingImports(files["src/App.tsx"] ? all : files).map((m) => m.path)])];
      if (missing.length) {
        const have = Object.keys(files).length + unplaced.length;
        return setOutcome({ text: `${have ? "Got that. " : ""}Still needed: ${missing.join(", ")}. If the chatbot sent ${missing.length > 1 ? "them" : "it"} too, paste the next one here. If not, send it this.`, reply: missingMessage(missing) });
      }
      const checked = validateSource(all);
      if (!checked.ok) return setOutcome({ text: "It doesn't build yet. Send this back to the chatbot.", reply: fixMessage(checked.errors) });
      const built = await buildInWorker(all, { runtime: true });
      if (!built.ok) return setOutcome({ text: "It doesn't build yet. Send this back to the chatbot.", reply: fixMessage(built.errors) });
      const save = async () => {
        setOutcome(null);
        setBusy("Saving");
        try {
          const target = app ?? (await api.createApp(checked.manifest.name));
          const dep = await api.createDeployment(target.id, { baseDeploymentId: from.id, files: { ...(from.id ? files : all), ...(built.lock && { [LOCK_FILE]: built.lock }) }, message });
          await uploadBuild(dep.id, built);
          base.current = { appId: target.id, id: dep.id, files: { ...all, ...(built.lock && { [LOCK_FILE]: built.lock }) } };
          setGot({});
          setLoose([]);
          setSize(Object.values(all).reduce((n, f) => n + f.length, 0));
          onSaved(target.id);
        } catch (e) {
          base.current = null; // look at the newest version again next time
          setOutcome({ text: (e as Error).message });
        } finally {
          setBusy(null);
        }
      };
      const problems = await findProblems(all, built.lock);
      if (problems.length) return setOutcome({ text: "It builds, but parts of it are likely to break when you use it. Send this back to the chatbot.", reply: problemsMessage(problems), keep: () => void save() });
      await save();
    } catch (e) {
      base.current = null;
      setOutcome({ text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const waiting = Object.keys(got);
  return (
    <div
      className="space-y-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={async (e) => {
        e.preventDefault();
        await addFiles(await fromDrop(e.dataTransfer.items));
      }}
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder="Paste the code here. If it came in pieces, paste them one at a time." aria-label="The chatbot's answer" spellCheck={false} className={`${inputClass} font-mono !text-[13px]`} />
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={add} disabled={!text.trim() || !!busy} className={primary}>{busy ? `${busy}…` : "Build it"}</button>
        <button onClick={() => picker.current?.click()} disabled={!!busy} className={secondary}>Add files it made</button>
        <input ref={picker} type="file" multiple hidden aria-label="Files the chatbot made" onChange={(e) => (e.target.files && void addFiles(fromInput(e.target.files)), (e.target.value = ""))} />
      </div>
      {waiting.length + loose.length > 0 && !busy && <p className="text-[13.5px] text-muted">Kept so far: {[...waiting, ...loose.map(() => "one more file")].join(", ")}</p>}
      {outcome && (
        <div role="status" className="space-y-3">
          <Notice>{outcome.text}</Notice>
          {outcome.reply && <Message text={outcome.reply}>{outcome.keep && <button onClick={outcome.keep} className={secondary}>Save it anyway</button>}</Message>}
        </div>
      )}
      {size > LARGE && <Notice>This app is getting large for copy and paste: chatbots start to forget parts of it. Codex and Claude Code can carry on with the same app. They're at the top of this page.</Notice>}
    </div>
  );
}
