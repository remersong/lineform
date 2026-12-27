// The web code editor: VS Code's editor (Monaco) with an explorer, tabs, problems and a status bar.
// ⌘S keeps your work in this browser and checks the build; "Save as draft" makes a new version.
import type { PackageInfo } from "@lineform/builder";
import { diffSource, findConflictMarkers, LOCK_FILE, sourcePathError } from "@lineform/contracts";
import { ArrowLeft, ChevronDown, ChevronRight, CircleAlert, Eye, FilePlus, Pencil, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type App } from "../api";
import { buildInWorker, findPackageTypes, uploadBuild } from "../build/client";
import { buttonClass, Notice, Spinner, subtleButtonClass } from "../components";
import { languageFor, loadTypes, monaco, setPackageTypes, themeFor, uriFor } from "../editor/monaco";
import { LivePreview } from "../editor/LivePreview";
import { clearWorkingCopy, loadWorkingCopy, parseProblem, saveWorkingCopy, type WorkingCopy } from "../editor/working-copy";
import { Link, navigate } from "../router";

type Problem = { path: string | null; line: number; column: number; text: string; severity: "error" | "warning" };
type Base = { id: string; number: number } | null;

const STARTER = (name: string): Record<string, string> => ({
  "lineform.json": JSON.stringify({ name, collections: { items: { access: "private" } } }, null, 2) + "\n",
  "index.html": `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n    <title>${name}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n`,
  "src/main.tsx": `import "@lineform/sdk";\nimport { createRoot } from "react-dom/client";\nimport { App } from "./App";\nimport "./index.css";\n\ncreateRoot(document.getElementById("root")!).render(<App />);\n`,
  "src/App.tsx": `export function App() {\n  return <h1 className="p-6 text-2xl font-semibold">${name}</h1>;\n}\n`,
  "src/index.css": `@import "tailwindcss";\n`,
});

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
const prefersDark = () => matchMedia("(prefers-color-scheme: dark)").matches;

export default function CodeEditor({ appId, versionNumber }: { appId: string; versionNumber?: number }) {
  const editorEl = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const files = useRef<Record<string, string>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [app, setApp] = useState<App | null>(null);
  const [base, setBase] = useState<Base>(null);
  const [original, setOriginal] = useState<Record<string, string>>({});
  const [rev, setRev] = useState(0); // bumps on every edit so derived state recomputes
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const [status, setStatus] = useState("");
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restore, setRestore] = useState<WorkingCopy | null>(null);
  const [notice, setNotice] = useState<{ tone: "neutral" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState<"dialog" | "busy" | null>(null);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<{ id: string; number: number } | null>(null);
  const [creating, setCreating] = useState(false);
  const [newPath, setNewPath] = useState("src/");
  const [quickOpen, setQuickOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [conflict, setConflict] = useState<{ id: string; number: number } | null>(null);
  const [packages, setPackages] = useState<PackageInfo[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const currentFiles = useCallback(() => files.current, []);

  // --- models: one Monaco model per file ---

  const modelFor = (path: string) => monaco.editor.getModel(uriFor(path));

  const addModel = useCallback((path: string, content: string) => {
    const model = monaco.editor.createModel(content, languageFor(path), uriFor(path));
    model.onDidChangeContent(() => {
      files.current[path] = model.getValue();
      setRev((r) => r + 1);
    });
    files.current[path] = content;
  }, []);

  const setFileModels = useCallback((next: Record<string, string>) => {
    for (const m of monaco.editor.getModels()) if (m.uri.scheme === "file" && !m.uri.path.includes("node_modules")) m.dispose();
    files.current = { ...next };
    for (const [path, content] of Object.entries(next)) addModel(path, content);
    setRev((r) => r + 1);
  }, [addModel]);

  // The npm packages the app was just built with (ADR-042): their exact versions are saved with the code, and their types help while typing.
  const typesFor = useRef<string | null>(null);
  const keepPackages = useCallback((lock: string | null, used: PackageInfo[]) => {
    setPackages(used);
    if ((files.current[LOCK_FILE] ?? null) !== lock) {
      const model = modelFor(LOCK_FILE);
      if (lock === null) {
        model?.dispose();
        delete files.current[LOCK_FILE];
        setTabs((t) => t.filter((p) => p !== LOCK_FILE));
        setActive((a) => (a === LOCK_FILE ? null : a));
      } else if (model) model.setValue(lock);
      else addModel(LOCK_FILE, lock);
      setRev((r) => r + 1);
    }
    if (typesFor.current === lock) return;
    typesFor.current = lock;
    if (lock === null) setPackageTypes({});
    else void findPackageTypes(lock).then((types) => typesFor.current === lock && setPackageTypes(types));
  }, [addModel]);

  const open = useCallback((path: string, line?: number, column?: number) => {
    const model = modelFor(path);
    if (!model || !editor.current) return;
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
    editor.current.setModel(model);
    if (line) {
      editor.current.revealLineInCenter(line);
      editor.current.setPosition({ lineNumber: line, column: column ?? 1 });
    }
    editor.current.focus();
  }, []);

  // --- load ---

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        loadTypes();
        const [a, deps] = await Promise.all([api.app(appId), api.deployments(appId)]);
        const start = versionNumber ? deps.find((d) => d.number === versionNumber) : deps[0];
        if (versionNumber && !start) throw new Error(`There's no version ${versionNumber}`);
        const src = start ? (await api.source(start.id)).files : STARTER(a.name);
        if (!live) return;
        setApp(a);
        setBase(start ? { id: start.id, number: start.number } : null);
        setOriginal(start ? src : {});
        setFileModels(src);
        const kept = loadWorkingCopy(appId);
        if (kept && Object.keys(diffSource(kept.files, src)).length) setRestore(kept);
      } catch (e) {
        if (live) setLoadError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [appId, versionNumber, setFileModels]);

  // --- editor instance ---

  useEffect(() => {
    if (!app || !editorEl.current || editor.current) return;
    const ed = monaco.editor.create(editorEl.current, {
      automaticLayout: true,
      fontSize: 13,
      tabSize: 2,
      minimap: { enabled: true },
      scrollBeyondLastLine: false,
      theme: themeFor(prefersDark()),
      model: null,
    });
    editor.current = ed;
    ed.onDidChangeCursorPosition((e) => setCursor({ line: e.position.lineNumber, column: e.position.column }));
    const first = ["src/App.tsx", "src/main.tsx", "lineform.json"].find((p) => p in files.current) ?? Object.keys(files.current)[0];
    if (first) open(first);
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onTheme = () => monaco.editor.setTheme(themeFor(media.matches));
    media.addEventListener("change", onTheme);
    return () => {
      media.removeEventListener("change", onTheme);
      ed.dispose();
      editor.current = null;
      for (const m of monaco.editor.getModels()) if (m.uri.scheme === "file" && !m.uri.path.includes("node_modules")) m.dispose();
    };
  }, [app, open]);

  // The editor gets narrower or wider when the preview opens or closes; re-lay it out from the left edge.
  useEffect(() => {
    const ed = editor.current;
    if (!ed) return;
    const t = setTimeout(() => {
      ed.layout();
      ed.setScrollLeft(0);
    }, 0);
    return () => clearTimeout(t);
  }, [previewOpen]);

  // --- derived state ---

  const changes = useMemo(() => (base ? diffSource(files.current, original) : files.current), [rev, base, original]);
  const changeCount = Object.keys(changes).length;
  const paths = useMemo(() => Object.keys(files.current).sort(), [rev]);

  // Keep work in this browser as you type (debounced).
  useEffect(() => {
    if (!app || restore) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (changeCount) saveWorkingCopy(appId, { baseId: base?.id ?? null, baseNumber: base?.number ?? null, files: files.current });
      else clearWorkingCopy(appId);
    }, 400);
  }, [rev, app, appId, base, changeCount, restore]);

  // --- check (⌘S) ---

  const applyProblems = useCallback((list: Problem[]) => {
    for (const m of monaco.editor.getModels()) monaco.editor.setModelMarkers(m, "build", []);
    const byPath = new Map<string, monaco.editor.IMarkerData[]>();
    for (const p of list) {
      if (!p.path) continue;
      const markers = byPath.get(p.path) ?? [];
      markers.push({
        severity: p.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        message: p.text,
        startLineNumber: p.line,
        startColumn: p.column,
        endLineNumber: p.line,
        endColumn: p.column + 1,
      });
      byPath.set(p.path, markers);
    }
    for (const [path, markers] of byPath) {
      const model = modelFor(path);
      if (model) monaco.editor.setModelMarkers(model, "build", markers);
    }
    setProblems(list);
  }, []);

  const check = useCallback(async () => {
    setStatus("Checking…");
    saveWorkingCopy(appId, { baseId: base?.id ?? null, baseNumber: base?.number ?? null, files: files.current });
    const snapshot = { ...files.current };
    const markers = findConflictMarkers(snapshot).map((m) => {
      const [path, line] = m.split(":");
      return { path: path!, line: Number(line), column: 1, text: "Unresolved merge conflict", severity: "error" as const };
    });
    const result = await buildInWorker(snapshot, { runtime: true }); // this build is what Save as draft uploads
    if (result.ok) keepPackages(result.lock, result.packages);
    const list: Problem[] = [
      ...markers,
      ...(result.ok ? [] : result.errors.map((e) => ({ ...parseProblem(e), severity: "error" as const }))),
      ...result.warnings.map((w) => ({ ...parseProblem(w), severity: "warning" as const })),
    ];
    applyProblems(list);
    setStatus(list.some((p) => p.severity === "error") ? "Build has problems" : "Build OK · saved in this browser");
    return { result, ok: result.ok && !markers.length };
  }, [appId, base, applyProblems, keepPackages]);

  // --- save as draft ---

  async function saveDraft(force = false) {
    setSaving("busy");
    setNotice(null);
    try {
      const { result, ok } = await check();
      if (!ok || !result.ok) {
        setSaving(null);
        setNotice({ tone: "error", text: "Fix the problems below before saving." });
        return;
      }
      const dep = await api.createDeployment(appId, {
        ...(base && { baseDeploymentId: base.id }),
        files: base ? diffSource(files.current, original) : files.current, // the check may have changed the package lock
        message: message.trim() || "Edited in the browser",
        ...(force && { force: true }),
      });
      await uploadBuild(dep.id, result, setStatus);
      setBase({ id: dep.id, number: dep.number });
      setOriginal({ ...files.current });
      clearWorkingCopy(appId);
      setSaved({ id: dep.id, number: dep.number });
      setMessage("");
      setSaving(null);
      setStatus(`Saved as version ${dep.number}`);
    } catch (e) {
      setSaving(null);
      if (e instanceof ApiError && e.status === 409) {
        const newest = (await api.deployments(appId))[0]!;
        setConflict({ id: newest.id, number: newest.number });
      } else setNotice({ tone: "error", text: (e as Error).message });
    }
  }

  // Someone saved a newer version (ADR-022: no merging): load theirs, discarding yours.
  async function loadVersion(dep: { id: string; number: number }) {
    const theirs = (await api.source(dep.id)).files;
    setFileModels(theirs);
    setBase({ id: dep.id, number: dep.number });
    setOriginal(theirs);
    setTabs((t) => t.filter((p) => p in theirs));
    if (active && active in theirs) open(active);
    clearWorkingCopy(appId);
    setConflict(null);
    setNotice({ tone: "neutral", text: `Loaded version ${dep.number}. Your changes were discarded.` });
  }

  // --- restore unsaved work ---

  async function doRestore() {
    if (!restore) return;
    // Keep the version the work started from, so saving still checks whether the app has moved on since.
    if (restore.baseId && restore.baseId !== base?.id) {
      const startedFrom = await api.source(restore.baseId).catch(() => null);
      if (startedFrom) {
        setBase({ id: restore.baseId, number: restore.baseNumber ?? 0 });
        setOriginal(startedFrom.files);
      }
    }
    setFileModels(restore.files);
    setRestore(null);
    if (active) open(active);
  }

  // --- file operations ---

  function createFile(e: React.FormEvent) {
    e.preventDefault();
    const path = newPath.trim();
    const err = sourcePathError(path) ?? (path in files.current ? `${path} already exists` : null);
    if (err) return setNotice({ tone: "error", text: err });
    addModel(path, "");
    setRev((r) => r + 1);
    setCreating(false);
    setNewPath("src/");
    open(path);
  }

  function renameFile(from: string) {
    const to = window.prompt("Rename to", from)?.trim();
    if (!to || to === from) return;
    const err = sourcePathError(to) ?? (to in files.current ? `${to} already exists` : null);
    if (err) return setNotice({ tone: "error", text: err });
    const content = files.current[from]!;
    modelFor(from)?.dispose();
    delete files.current[from];
    addModel(to, content);
    setTabs((t) => t.map((p) => (p === from ? to : p)));
    setRev((r) => r + 1);
    open(to);
  }

  function deleteFile(path: string) {
    if (!window.confirm(`Delete ${path}? You can bring it back by not saving, or from an older version.`)) return;
    modelFor(path)?.dispose();
    delete files.current[path];
    closeTab(path);
    setRev((r) => r + 1);
  }

  function closeTab(path: string) {
    setTabs((t) => {
      const next = t.filter((p) => p !== path);
      if (active === path) {
        const fallback = next[next.length - 1] ?? null;
        setActive(fallback);
        if (fallback) editor.current?.setModel(modelFor(fallback));
        else editor.current?.setModel(null);
      }
      return next;
    });
  }

  // --- keyboard: ⌘S check, ⌘P quick open ---

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!restore) check();
      } else if (mod && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setQuickOpen(true);
      } else if (e.key === "Escape") {
        setQuickOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [check, restore]);

  useEffect(() => {
    if (!changeCount) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault(); // work is kept in this browser, but say so anyway
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changeCount]);

  if (loadError) {
    return (
      <div className="mx-auto max-w-md p-6">
        <Notice tone="error">{loadError}</Notice>
      </div>
    );
  }

  const fileState = (path: string) => (!base ? "added" : !(path in original) ? "added" : original[path] !== files.current[path] ? "modified" : null);
  const errorCount = problems?.filter((p) => p.severity === "error").length ?? 0;

  return (
    <div className="flex h-full flex-col bg-white text-sm dark:bg-[#1e1e1e]">
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 px-3 dark:border-[#333]">
        <Link to={`/apps/${appId}/manage`} aria-label="Back to app" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#2a2a2a]">
          <ArrowLeft className="size-4" />
        </Link>
        <span className="font-medium">{app?.name ?? "…"}</span>
        <span className="text-xs text-slate-400">{base ? `editing from version ${base.number}` : "first version"}</span>
        <span className="flex-1" />
        <span className="text-xs text-slate-500">{changeCount ? `${changeCount} change${changeCount === 1 ? "" : "s"}` : "No changes"}</span>
        <button
          className={`${subtleButtonClass} ${previewOpen ? "text-sky-600 dark:text-sky-400" : ""}`}
          onClick={() => setPreviewOpen((o) => !o)}
          aria-pressed={previewOpen}
          title="Live preview: updates as you type"
        >
          <Eye className="size-4" /> Preview
        </button>
        <button className={subtleButtonClass} onClick={() => setQuickOpen(true)} title="Go to file (⌘P)">
          <Search className="size-4" />
        </button>
        <button className={subtleButtonClass} onClick={() => check()} disabled={!!restore || !app} title="Check the build and keep work in this browser (⌘S)">
          Check
        </button>
        <button className={buttonClass} onClick={() => setSaving("dialog")} disabled={!changeCount || !!restore || saving === "busy"}>
          {saving === "busy" ? "Saving…" : "Save as draft"}
        </button>
      </header>

      {restore && (
        <div className="flex shrink-0 items-center gap-2 bg-amber-50 px-3 py-2 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <span className="flex-1">
            You have unsaved changes from {new Date(restore.savedAt).toLocaleString()}
            {restore.baseNumber && restore.baseNumber !== base?.number ? ` (started from version ${restore.baseNumber})` : ""}.
          </span>
          <button
            className={subtleButtonClass}
            onClick={() => {
              clearWorkingCopy(appId);
              setRestore(null);
            }}
          >
            Discard
          </button>
          <button className={buttonClass} onClick={doRestore}>
            Restore
          </button>
        </div>
      )}
      {notice && (
        <div className="shrink-0 px-3 pt-2">
          <Notice tone={notice.tone}>
            <div className="flex items-start gap-2">
              <span className="flex-1">{notice.text}</span>
              <button aria-label="Dismiss" onClick={() => setNotice(null)}>
                <X className="size-4" />
              </button>
            </div>
          </Notice>
        </div>
      )}
      {saved && (
        <div className="flex shrink-0 items-center gap-2 bg-emerald-50 px-3 py-2 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          <span className="flex-1">
            Saved as <strong>version {saved.number}</strong> (a draft).
          </span>
          <button className={subtleButtonClass} onClick={() => navigate(`/apps/${appId}/preview/${saved.id}`)}>
            Try it
          </button>
          <button
            className={buttonClass}
            onClick={async () => {
              await api.promote(appId, saved.id);
              navigate(`/apps/${appId}`);
            }}
          >
            Use this version
          </button>
          <button aria-label="Dismiss" onClick={() => setSaved(null)}>
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Explorer */}
        <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-50 dark:border-[#333] dark:bg-[#252526]">
          <div className="flex items-center justify-between px-3 py-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Explorer
            <button aria-label="New file" title="New file" onClick={() => setCreating(true)} className="rounded p-1 hover:bg-slate-200 dark:hover:bg-[#333]">
              <FilePlus className="size-4" />
            </button>
          </div>
          {creating && (
            <form onSubmit={createFile} className="px-2 pb-2">
              <input
                autoFocus
                value={newPath}
                onChange={(e) => setNewPath(e.target.value)}
                onBlur={() => setCreating(false)}
                onKeyDown={(e) => e.key === "Escape" && setCreating(false)}
                aria-label="New file path"
                className="w-full rounded border border-sky-500 bg-white px-2 py-1 font-mono text-xs dark:bg-[#1e1e1e]"
              />
            </form>
          )}
          <FileTree
            paths={paths}
            active={active}
            collapsed={collapsed}
            onToggle={(dir) => setCollapsed((c) => new Set(c.has(dir) ? [...c].filter((d) => d !== dir) : [...c, dir]))}
            onOpen={(p) => open(p)}
            onRename={renameFile}
            onDelete={deleteFile}
            stateOf={fileState}
          />
          {base && Object.entries(changes).some(([, c]) => c === null) && (
            <div className="border-t border-slate-200 px-3 py-2 text-xs text-red-600 dark:border-[#333]">
              Deleted: {Object.entries(changes).filter(([, c]) => c === null).map(([p]) => p).join(", ")}
            </div>
          )}
        </aside>

        {/* Editor */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div role="tablist" className="flex h-9 shrink-0 overflow-x-auto border-b border-slate-200 bg-slate-50 dark:border-[#333] dark:bg-[#252526]">
            {tabs.map((t) => (
              <div
                key={t}
                role="tab"
                aria-selected={t === active}
                className={`group flex shrink-0 cursor-pointer items-center gap-1.5 border-r border-slate-200 px-3 font-mono text-xs dark:border-[#333] ${
                  t === active ? "bg-white dark:bg-[#1e1e1e]" : "text-slate-500"
                }`}
                onClick={() => open(t)}
              >
                {t.split("/").pop()}
                {fileState(t) && <span className="text-amber-500">●</span>}
                <button
                  aria-label={`Close ${t}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(t);
                  }}
                  className="rounded opacity-50 hover:bg-slate-200 hover:opacity-100 dark:hover:bg-[#333]"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="relative min-h-0 flex-1">
            <div ref={editorEl} className="absolute inset-0" />
            {!app && (
              <div className="absolute inset-0 grid place-items-center">
                <Spinner label="Loading the editor" />
              </div>
            )}
            {app && !active && <div className="absolute inset-0 grid place-items-center text-slate-400">Open a file from the explorer, or press ⌘P</div>}
          </div>

          {/* Problems */}
          {problems && (
            <section className="max-h-40 shrink-0 overflow-y-auto border-t border-slate-200 dark:border-[#333]">
              <div className="flex items-center justify-between px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Problems {problems.length > 0 && `(${problems.length})`}
                <button aria-label="Close problems" onClick={() => setProblems(null)}>
                  <X className="size-3.5" />
                </button>
              </div>
              {problems.length === 0 ? (
                <p className="px-3 pb-2 text-xs text-emerald-600">No problems. The app builds.</p>
              ) : (
                <ul className="pb-1 font-mono text-xs">
                  {problems.map((p, i) => (
                    <li key={i}>
                      <button
                        className="flex w-full items-start gap-2 px-3 py-1 text-left hover:bg-slate-100 dark:hover:bg-[#2a2a2a]"
                        onClick={() => p.path && p.path in files.current && open(p.path, p.line, p.column)}
                      >
                        <CircleAlert className={`mt-0.5 size-3.5 shrink-0 ${p.severity === "error" ? "text-red-500" : "text-amber-500"}`} />
                        <span className="flex-1 whitespace-pre-wrap">{p.text}</span>
                        {p.path && (
                          <span className="text-slate-400">
                            {p.path}:{p.line}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </main>
        {previewOpen && app && (
          <aside className="w-[420px] shrink-0 border-l border-slate-200 dark:border-[#333]">
            <LivePreview
              app={app}
              files={currentFiles}
              rev={rev}
              onPackages={keepPackages}
              onBuilt={(errs, warns) => {
                applyProblems([
                  ...errs.map((e) => ({ ...parseProblem(e), severity: "error" as const })),
                  ...warns.map((w) => ({ ...parseProblem(w), severity: "warning" as const })),
                ]);
                setStatus(errs.length ? "Build has problems" : "Build OK");
              }}
            />
          </aside>
        )}
      </div>

      {/* Status bar */}
      <footer className="flex h-6 shrink-0 items-center gap-4 bg-sky-700 px-3 text-xs text-white">
        <span>{base ? `Version ${base.number}` : "New app"}</span>
        <span>{status || (changeCount ? "Unsaved changes are kept in this browser" : "")}</span>
        <span className="flex-1" />
        {packages.length > 0 && (
          <span title={packages.map((p) => `${p.name} ${p.version}: ${kb(p.bytes)}`).join("\n")}>
            {packages.length} npm package{packages.length === 1 ? "" : "s"}, {kb(packages.reduce((n, p) => n + p.bytes, 0))}
          </span>
        )}
        {problems && <span>{errorCount ? `${errorCount} error${errorCount === 1 ? "" : "s"}` : "No errors"}</span>}
        {active && (
          <span>
            Ln {cursor.line}, Col {cursor.column} · {languageFor(active)}
          </span>
        )}
      </footer>

      {saving === "dialog" && (
        <div role="dialog" aria-modal="true" aria-label="Save as draft" className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4">
          <form
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900"
            onSubmit={(e) => {
              e.preventDefault();
              saveDraft();
            }}
          >
            <h2 className="font-semibold">Save as a new draft</h2>
            <p className="text-slate-500">
              {changeCount} change{changeCount === 1 ? "" : "s"}
              {base ? ` from version ${base.number}` : ""}. It's checked and built first; you can try it before anyone sees it.
            </p>
            <input
              autoFocus
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={200}
              placeholder="What changed? (optional)"
              className="w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className={subtleButtonClass} onClick={() => setSaving(null)}>
                Cancel
              </button>
              <button className={buttonClass}>Save as draft</button>
            </div>
          </form>
        </div>
      )}

      {conflict && (
        <div role="dialog" aria-modal="true" aria-label="The app changed" className="fixed inset-0 z-20 grid place-items-center bg-slate-950/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
            <h2 className="font-semibold">The app changed</h2>
            <p className="text-slate-600 dark:text-slate-300">
              <strong>Version {conflict.number}</strong> was saved while you were editing (you started from version {base?.number}).
            </p>
            <button className={`${buttonClass} w-full justify-center`} onClick={() => (setConflict(null), saveDraft(true))}>
              Upload mine anyway
            </button>
            <button className={`${subtleButtonClass} w-full justify-center`} onClick={() => loadVersion(conflict)}>
              Discard mine and load version {conflict.number}
            </button>
            <p className="text-xs text-slate-500">Uploading makes your files the newest version; version {conflict.number} stays in the history.</p>
          </div>
        </div>
      )}

      {quickOpen && <QuickOpen paths={paths} onPick={(p) => (setQuickOpen(false), open(p))} onClose={() => setQuickOpen(false)} />}
    </div>
  );
}

function FileTree(props: {
  paths: string[];
  active: string | null;
  collapsed: Set<string>;
  onToggle: (dir: string) => void;
  onOpen: (path: string) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  stateOf: (path: string) => "added" | "modified" | null;
}) {
  // Rows: folders (once each) and files, indented by depth; files in collapsed folders are hidden.
  const rows: { kind: "dir" | "file"; path: string; depth: number }[] = [];
  const seenDirs = new Set<string>();
  for (const path of props.paths) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (!seenDirs.has(dir)) {
        seenDirs.add(dir);
        rows.push({ kind: "dir", path: dir, depth: i - 1 });
      }
    }
    rows.push({ kind: "file", path, depth: parts.length - 1 });
  }
  const hidden = (path: string) => [...props.collapsed].some((d) => path.startsWith(`${d}/`));

  return (
    <ul className="flex-1 overflow-y-auto pb-2 font-mono text-xs">
      {rows
        .filter((r) => !hidden(r.path))
        .map((r) => {
          const name = r.path.split("/").pop();
          const pad = { paddingLeft: 12 + r.depth * 12 };
          if (r.kind === "dir") {
            const isCollapsed = props.collapsed.has(r.path);
            return (
              <li key={`d:${r.path}`}>
                <button style={pad} className="flex w-full items-center gap-1 py-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-[#2a2d2e]" onClick={() => props.onToggle(r.path)}>
                  {isCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                  {name}
                </button>
              </li>
            );
          }
          const state = props.stateOf(r.path);
          return (
            <li key={r.path} className="group relative">
              <button
                style={{ paddingLeft: 12 + r.depth * 12 + 14 }}
                className={`flex w-full items-center gap-1 py-1 pr-14 text-left hover:bg-slate-200 dark:hover:bg-[#2a2d2e] ${
                  props.active === r.path ? "bg-sky-100 dark:bg-[#37373d]" : ""
                } ${state === "added" ? "text-emerald-700 dark:text-emerald-400" : state === "modified" ? "text-amber-700 dark:text-amber-400" : ""}`}
                onClick={() => props.onOpen(r.path)}
              >
                <span className="truncate">{name}</span>
                {state && <span className="ml-auto pl-1 text-[10px]">{state === "added" ? "A" : "M"}</span>}
              </button>
              <span className="absolute top-0.5 right-1 hidden gap-0.5 group-hover:flex">
                <button aria-label={`Rename ${r.path}`} onClick={() => props.onRename(r.path)} className="rounded p-0.5 hover:bg-slate-300 dark:hover:bg-[#444]">
                  <Pencil className="size-3" />
                </button>
                <button aria-label={`Delete ${r.path}`} onClick={() => props.onDelete(r.path)} className="rounded p-0.5 hover:bg-slate-300 dark:hover:bg-[#444]">
                  <Trash2 className="size-3" />
                </button>
              </span>
            </li>
          );
        })}
    </ul>
  );
}

function QuickOpen({ paths, onPick, onClose }: { paths: string[]; onPick: (p: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const matches = paths.filter((p) => {
    // Fuzzy: the query's letters appear in order.
    let i = 0;
    for (const ch of p.toLowerCase()) if (ch === q.toLowerCase()[i]) i++;
    return i === q.length;
  });
  return (
    <div className="fixed inset-0 z-30 flex justify-center bg-slate-950/20 pt-24" onClick={onClose}>
      <div className="h-fit w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-[#252526]" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          placeholder="Go to file…"
          aria-label="Go to file"
          onChange={(e) => {
            setQ(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") setIndex((i) => Math.min(i + 1, matches.length - 1));
            if (e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
            if (e.key === "Enter" && matches[index]) onPick(matches[index]);
          }}
          className="w-full border-b border-slate-200 bg-transparent px-4 py-3 outline-none dark:border-[#333]"
        />
        <ul className="max-h-72 overflow-y-auto py-1 font-mono text-xs">
          {matches.map((p, i) => (
            <li key={p}>
              <button className={`w-full px-4 py-1.5 text-left ${i === index ? "bg-sky-100 dark:bg-[#04395e]" : ""}`} onClick={() => onPick(p)}>
                {p}
              </button>
            </li>
          ))}
          {!matches.length && <li className="px-4 py-2 text-slate-400">No matching files</li>}
        </ul>
      </div>
    </div>
  );
}
