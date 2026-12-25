import { ChevronRight, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type App, type DataEnv, type ViewerDoc } from "../api";
import { Notice, subtleButtonClass } from "../components";
import { relativeTime } from "../versions";

const RESERVED = new Set(["id", "ownerId", "ownerEmail", "createdAt", "updatedAt"]);
const fieldsOf = (doc: ViewerDoc) => Object.fromEntries(Object.entries(doc).filter(([k]) => !RESERVED.has(k)));

/**
 * What an app has saved. Live data is read-only here (change it through the app); test data, which previews and
 * live preview use, can be edited, deleted and reset.
 */
export function DataViewer({ app, declared = [] }: { app: App; declared?: string[] }) {
  const [env, setEnv] = useState<DataEnv>("prod");
  const [collections, setCollections] = useState<{ name: string; count: number; lastUpdated: string }[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [docs, setDocs] = useState<{ items: ViewerDoc[]; nextCursor?: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string; isNew?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editable = env === "preview";

  const loadCollections = useCallback(async () => {
    try {
      const found = (await api.dataCollections(app.id, env)).collections;
      // Also show declared collections that have nothing yet, so there's somewhere to add test data.
      const empty = declared.filter((name) => !found.some((c) => c.name === name)).map((name) => ({ name, count: 0, lastUpdated: "" }));
      setCollections([...found, ...empty].sort((a, b) => a.name.localeCompare(b.name)));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [app.id, env, declared.join()]);

  const loadDocs = useCallback(
    async (collection: string, cursor?: string) => {
      const page = await api.dataDocs(app.id, env, collection, cursor);
      setDocs((d) => (cursor && d ? { items: [...d.items, ...page.items], nextCursor: page.nextCursor } : page));
    },
    [app.id, env],
  );

  useEffect(() => {
    setOpen(null);
    setDocs(null);
    loadCollections();
  }, [loadCollections]);

  useEffect(() => {
    if (open) loadDocs(open).catch((e: Error) => setError(e.message));
  }, [open, loadDocs]);

  async function save() {
    if (!editing || !open) return;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(editing.text);
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("A document is a JSON object, like {\"text\": \"hi\"}");
    } catch (e) {
      return setError((e as Error).message);
    }
    try {
      await api.saveTestDoc(app.id, open, editing.id.trim(), data);
      setEditing(null);
      setError(null);
      await Promise.all([loadDocs(open), loadCollections()]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(doc: ViewerDoc) {
    if (!open || !window.confirm(`Delete test document "${doc.id}"?`)) return;
    await api.deleteTestDoc(app.id, open, doc.id);
    await Promise.all([loadDocs(open), loadCollections()]);
  }

  async function reset() {
    if (!window.confirm("Delete all of this app's test data? Live data isn't touched.")) return;
    const r = await api.resetTestData(app.id);
    setError(null);
    setOpen(null);
    setDocs(null);
    await loadCollections();
    window.alert(`Deleted ${r.deleted} test document${r.deleted === 1 ? "" : "s"}.`);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Which data" className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
          {(["prod", "preview"] as const).map((e) => (
            <button
              key={e}
              role="tab"
              aria-selected={env === e}
              onClick={() => setEnv(e)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${env === e ? "bg-white shadow-sm dark:bg-slate-800" : "text-slate-500"}`}
            >
              {e === "prod" ? "Live data" : "Test data"}
            </button>
          ))}
        </div>
        <span className="flex-1 text-xs text-slate-500">{editable ? "Used by previews and live preview. Safe to change." : "Read-only here. People change it through the app."}</span>
        {editable && (
          <button className={subtleButtonClass} onClick={reset}>
            <RotateCcw className="size-4" /> Reset test data
          </button>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {collections?.length === 0 && !declared.length && <p className="text-sm text-slate-500">{editable ? "No test data yet." : "Nothing saved yet."}</p>}
      <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {collections?.map((c) => (
          <li key={c.name}>
            <button onClick={() => setOpen(open === c.name ? null : c.name)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-900">
              <ChevronRight className={`size-4 text-slate-400 transition-transform ${open === c.name ? "rotate-90" : ""}`} />
              <span className="flex-1 font-medium">{c.name}</span>
              <span className="text-sm text-slate-500">
                {c.count ? `${c.count} · updated ${relativeTime(c.lastUpdated)}` : "empty"}
              </span>
            </button>
            {open === c.name && docs && (
              <div className="space-y-2 border-t border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                {editable && (
                  <button className={subtleButtonClass} onClick={() => setEditing({ id: "", text: "{\n  \n}", isNew: true })}>
                    Add test document
                  </button>
                )}
                {editing?.isNew && <Editor editing={editing} setEditing={setEditing} onSave={save} />}
                {docs.items.map((d) => (
                  <div key={d.id} className="rounded-xl bg-white p-3 text-sm dark:bg-slate-950">
                    <div className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <code className="font-medium text-slate-700 dark:text-slate-300">{d.id}</code>
                      <span>{d.ownerEmail ?? d.ownerId}</span>
                      <span className="flex-1">updated {relativeTime(d.updatedAt)}</span>
                      {editable && (
                        <>
                          <button className="underline" onClick={() => setEditing({ id: d.id, text: JSON.stringify(fieldsOf(d), null, 2) })}>
                            Edit
                          </button>
                          <button aria-label={`Delete ${d.id}`} onClick={() => remove(d)}>
                            <Trash2 className="size-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                    {editing?.id === d.id && !editing.isNew ? (
                      <Editor editing={editing} setEditing={setEditing} onSave={save} />
                    ) : (
                      <pre className="overflow-x-auto text-xs whitespace-pre-wrap text-slate-700 dark:text-slate-300">{JSON.stringify(fieldsOf(d), null, 2)}</pre>
                    )}
                  </div>
                ))}
                {docs.nextCursor && (
                  <button className={subtleButtonClass} onClick={() => loadDocs(c.name, docs.nextCursor)}>
                    Load more
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Editor({
  editing,
  setEditing,
  onSave,
}: {
  editing: { id: string; text: string; isNew?: boolean };
  setEditing: (e: { id: string; text: string; isNew?: boolean } | null) => void;
  onSave: () => void;
}) {
  return (
    <div className="space-y-2 rounded-xl bg-white p-3 dark:bg-slate-950">
      {editing.isNew && (
        <input
          placeholder="Document id (e.g. 2026-12-24)"
          value={editing.id}
          onChange={(e) => setEditing({ ...editing, id: e.target.value })}
          className="w-full rounded-lg border border-slate-300 bg-transparent px-2 py-1.5 font-mono text-xs dark:border-slate-700"
        />
      )}
      <textarea
        aria-label="Document JSON"
        value={editing.text}
        onChange={(e) => setEditing({ ...editing, text: e.target.value })}
        rows={Math.min(14, editing.text.split("\n").length + 1)}
        className="w-full rounded-lg border border-slate-300 bg-transparent p-2 font-mono text-xs dark:border-slate-700"
      />
      <div className="flex gap-2">
        <button className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-white dark:text-slate-900" disabled={!editing.id.trim()} onClick={onSave}>
          Save
        </button>
        <button className={subtleButtonClass} onClick={() => setEditing(null)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
