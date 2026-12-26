// Making a new app: with Claude (Lineform as a connector), or on your computer: download the template, change it with
// Claude Code or any editor, then upload the folder or zip here. The upload becomes the app's version 1, a draft that the
// app page builds, lets you try and makes live.
import { NAME } from "../brand";
import { validateSource } from "@euclid/contracts";
import { Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { downloadTemplate, fromDrop, fromInput, readUpload } from "../code-transfer";
import { Notice } from "../components";
import { navigate } from "../router";
import { useWorkspace } from "../shell";

type Prepared = { files: Record<string, string>; problems: string[] };

export function NewAppDialog({ onClose }: { onClose: () => void }) {
  const { reload } = useWorkspace();
  const mcp = `${location.origin}/mcp`;
  const [copied, setCopied] = useState(false);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [onClose]);

  async function prepare(entries: { path: string; file: File }[]) {
    setError(null);
    try {
      const { files } = await readUpload(entries);
      if (!files["euclid.json"]) throw new Error("That doesn't look like an app: there's no euclid.json. Upload the folder you downloaded, or a zip of it.");
      const checked = validateSource(files);
      let manifestName = "";
      try {
        manifestName = String((JSON.parse(files["euclid.json"]) as { name?: unknown }).name ?? "");
      } catch {}
      setName(manifestName === "My App" ? "" : manifestName);
      setPrepared({ files, problems: checked.ok ? [] : checked.errors });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function create() {
    if (!prepared || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const files = { ...prepared.files };
      try {
        files["euclid.json"] = JSON.stringify({ ...JSON.parse(files["euclid.json"]!), name: name.trim() }, null, 2) + "\n";
      } catch {}
      if (files["index.html"]) files["index.html"] = files["index.html"].replace(/<title>.*<\/title>/, `<title>${name.trim().replace(/[<&]/g, "")}</title>`);
      const app = await api.createApp(name.trim());
      await api.createDeployment(app.id, { files, message: "Uploaded" });
      reload();
      onClose();
      navigate(`/apps/${app.id}/manage`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const step = "border-t border-line pt-5 first:border-0 first:pt-0";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-[480px] space-y-5 rounded-[24px] bg-menu p-6 shadow-2xl ring-1 ring-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center">
          <h2 className="flex-1 text-[20px] font-extrabold tracking-tight">New app</h2>
          <button aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink">
            <X className="size-[18px]" />
          </button>
        </div>

        <section className={step}>
          <p className="font-bold">With Claude</p>
          <p className="mt-0.5 text-[13.5px] text-muted">Add {NAME} as a connector, then describe the app.</p>
          <button
            onClick={() => navigator.clipboard.writeText(mcp).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1400)))}
            className="mt-2.5 block w-full rounded-[12px] bg-surface px-3 py-2.5 text-left font-mono text-[13px] break-all transition hover:ring-1 hover:ring-line"
          >
            {copied ? "Copied" : mcp}
          </button>
        </section>

        <section className={step}>
          <p className="font-bold">On your computer</p>
          <p className="mt-0.5 text-[13.5px] text-muted">Change the template with Claude Code or any editor, then upload it.</p>
          <button
            onClick={() => downloadTemplate().catch((e: Error) => setError(e.message))}
            className="mt-2.5 flex h-10 items-center gap-2 rounded-[12px] bg-surface px-4 text-[14px] font-semibold ring-1 ring-line transition hover:ring-brand"
          >
            <Download className="size-4" />
            Download the template
          </button>

          {!prepared ? (
            <div
              onDragOver={(e) => (e.preventDefault(), setDragging(true))}
              onDragLeave={() => setDragging(false)}
              onDrop={async (e) => {
                e.preventDefault();
                setDragging(false);
                await prepare(await fromDrop(e.dataTransfer.items));
              }}
              className={`mt-3 rounded-[16px] border-2 border-dashed px-4 py-6 text-center transition ${dragging ? "border-brand bg-brand/5" : "border-line"}`}
            >
              <p className="text-[14px] font-semibold">Drop the app's folder or zip here</p>
              <div className="mt-2.5 flex justify-center gap-2 text-[13px] font-semibold">
                <button onClick={() => zipInput.current?.click()} className="rounded-[9px] px-2.5 py-1 text-brand hover:bg-brand/10">Choose a zip</button>
                <button onClick={() => folderInput.current?.click()} className="rounded-[9px] px-2.5 py-1 text-brand hover:bg-brand/10">Choose a folder</button>
              </div>
              <input ref={zipInput} type="file" accept=".zip" hidden onChange={(e) => e.target.files && prepare(fromInput(e.target.files))} />
              <input
                ref={folderInput}
                type="file"
                {...({ webkitdirectory: "" } as object)}
                hidden
                onChange={(e) => e.target.files && prepare(fromInput(e.target.files))}
              />
            </div>
          ) : (
            <div className="mt-3 space-y-3 rounded-[16px] bg-surface p-4">
              <div className="flex items-baseline">
                <p className="flex-1 text-[13.5px] font-semibold">{Object.keys(prepared.files).length} files ready</p>
                <button onClick={() => setPrepared(null)} className="text-[12.5px] font-semibold text-muted hover:text-ink">Choose others</button>
              </div>
              {prepared.problems.length > 0 && (
                <Notice tone="error">
                  {prepared.problems.slice(0, 4).map((p) => (
                    <span key={p} className="block">{p}</span>
                  ))}
                </Notice>
              )}
              <div className="flex gap-2">
                <input
                  autoFocus
                  value={name}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && create()}
                  placeholder="Name"
                  aria-label="App name"
                  className="h-10 min-w-0 flex-1 rounded-[12px] bg-tile px-3.5 text-[14.5px] ring-1 ring-line outline-none focus:ring-2 focus:ring-brand"
                />
                <button onClick={create} disabled={!name.trim() || busy || prepared.problems.length > 0} className="h-10 rounded-[12px] bg-brand px-4 text-[14px] font-semibold text-white disabled:opacity-30">
                  {busy ? "Creating…" : "Create app"}
                </button>
              </div>
            </div>
          )}
        </section>

        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </div>
  );
}
