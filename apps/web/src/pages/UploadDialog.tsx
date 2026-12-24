import { diffSource, findConflictMarkers, validateSource } from "@euclid/contracts";
import { FolderUp, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { api, ApiError, type App, type Deployment } from "../api";
import { fromDrop, fromInput, readUpload, type DownloadOrigin } from "../code-transfer";
import { buttonClass, Notice, subtleButtonClass } from "../components";

type Prepared = {
  files: Record<string, string>;
  ignored: number;
  changes: Record<string, string | null>;
  basePaths: Set<string>;
  problems: string[];
  origin: DownloadOrigin | null;
};

/** Upload a zip or folder as a new draft, after showing what changes compared to the newest version. */
export function UploadDialog({ app, newest, onClose, onSaved }: { app: App; newest?: Deployment; onClose: () => void; onSaved: () => void }) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  async function prepare(entries: { path: string; file: File }[]) {
    setError(null);
    try {
      const { files, ignored, origin } = await readUpload(entries);
      if (!Object.keys(files).length) throw new Error("No app files found. Upload a folder or zip containing euclid.json and src/.");
      const base = newest ? (await api.source(newest.id)).files : {};
      const checked = validateSource(files);
      const markers = findConflictMarkers(files);
      setPrepared({
        files,
        ignored,
        changes: diffSource(files, base),
        basePaths: new Set(Object.keys(base)),
        origin,
        problems: [...(checked.ok ? [] : checked.errors), ...markers.map((m) => `Unresolved merge conflict at ${m}`)],
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    if (!prepared) return;
    setBusy(true);
    try {
      await api.createDeployment(app.id, { baseDeploymentId: newest?.id, files: prepared.changes, message: message.trim() || "Uploaded files" });
      onSaved();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 409
          ? "Someone saved a newer version while you were uploading. Close this, then upload again to compare with it."
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  const changed = prepared ? Object.entries(prepared.changes) : [];
  const kind = (path: string, content: string | null) => (content === null ? "Delete" : prepared?.basePaths.has(path) ? "Change" : "Add");

  return (
    <div role="dialog" aria-modal="true" aria-label="Upload files" className="fixed inset-0 z-10 grid place-items-center bg-slate-950/40 p-4">
      <div className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Upload files as a new draft</h2>
          <button aria-label="Close" onClick={onClose} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="size-4" />
          </button>
        </div>

        {!prepared && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setDragging(false);
              prepare(await fromDrop(e.dataTransfer.items));
            }}
            className={`space-y-3 rounded-2xl border-2 border-dashed p-6 text-center text-sm ${dragging ? "border-sky-500 bg-sky-50 dark:bg-sky-950" : "border-slate-300 dark:border-slate-700"}`}
          >
            <p>Drop the app's folder or a zip here</p>
            <div className="flex justify-center gap-2">
              <button className={subtleButtonClass} onClick={() => folderInput.current?.click()}>
                <FolderUp className="size-4" /> Choose folder
              </button>
              <button className={subtleButtonClass} onClick={() => zipInput.current?.click()}>
                <Upload className="size-4" /> Choose zip
              </button>
            </div>
            <input ref={zipInput} type="file" accept=".zip" hidden onChange={(e) => e.target.files && prepare(fromInput(e.target.files))} />
            <input
              ref={folderInput}
              type="file"
              hidden
              {...({ webkitdirectory: "" } as object)}
              onChange={(e) => e.target.files && prepare(fromInput(e.target.files))}
            />
            <p className="text-xs text-slate-400">Only euclid.json, index.html and src/ are used. node_modules and hidden files are skipped.</p>
          </div>
        )}

        {prepared && (
          <div className="space-y-3 text-sm">
            <p>
              {newest ? `Compared with version ${newest.number}` : "First version"}: <strong>{changed.length}</strong> file
              {changed.length === 1 ? "" : "s"} {newest ? "changed" : "added"}
              {prepared.ignored ? `, ${prepared.ignored} ignored` : ""}.
            </p>
            {changed.length > 0 && (
              <ul className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 font-mono text-xs dark:border-slate-800">
                {changed.map(([path, content]) => (
                  <li key={path} className="flex gap-3 border-b border-slate-100 px-3 py-1.5 last:border-0 dark:border-slate-800">
                    <span className={content === null ? "text-red-600" : "text-slate-500"}>{kind(path, content)}</span>
                    {path}
                  </li>
                ))}
              </ul>
            )}
            {prepared.origin && prepared.origin.appId !== app.id && (
              <Notice tone="error">These files were downloaded from a different app. Check you picked the right folder.</Notice>
            )}
            {prepared.origin?.appId === app.id && newest && prepared.origin.deploymentId !== newest.id && (
              <Notice>
                You downloaded <strong>version {prepared.origin.number}</strong>, but <strong>version {newest.number}</strong>
                {newest.message ? ` ("${newest.message}")` : ""} is newer. Saving makes your files the new draft, replacing version{" "}
                {newest.number}'s changes.
              </Notice>
            )}
            {prepared.problems.length > 0 && (
              <Notice tone="error">
                <p className="font-medium">Fix these before uploading:</p>
                <ul className="mt-1 list-disc pl-5">
                  {prepared.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </Notice>
            )}
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">What changed? (optional)</span>
              <input value={message} maxLength={200} onChange={(e) => setMessage(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" />
            </label>
            <div className="flex justify-end gap-2">
              <button className={subtleButtonClass} onClick={() => setPrepared(null)}>
                Choose different files
              </button>
              <button className={buttonClass} disabled={busy || !changed.length || prepared.problems.length > 0} onClick={save}>
                {busy ? "Saving…" : "Save as draft"}
              </button>
            </div>
          </div>
        )}

        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </div>
  );
}
