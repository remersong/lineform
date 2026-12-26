import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Screen, Scroll, Segmented, SwipeRow } from "@lineform/ui";
import { useState } from "react";
import { addNote, isMine, removeNote, toggleNote, useAuthor, useNotes, useStats, type Space } from "./data";

export function App() {
  const { ready, error } = useLineform();
  const [space, setSpace] = useState<Space>("notes");
  const { data: notes } = useNotes(space);
  const author = useAuthor();
  const stats = useStats(notes?.length);
  const [text, setText] = useState("");

  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setText("");
    await addNote(space, text.trim());
  }

  return (
    // The screen fits the phone; only the list scrolls.
    <Screen className="mx-auto max-w-md gap-4 p-4 text-slate-900">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight">{lineform.app.name}</h1>
        {stats && <p className="text-sm text-slate-500">{stats.notes + stats.board === 1 ? "1 note" : `${stats.notes + stats.board} notes`} from everyone so far</p>}
      </div>
      <Segmented
        label="Whose notes"
        value={space}
        onChange={setSpace}
        options={[
          { value: "notes", label: "Just me" },
          { value: "board", label: "Everyone" },
        ]}
      />
      <form onSubmit={add} className="flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={space === "notes" ? "A note for yourself" : "A note for everyone"}
          className="min-w-0 flex-1 rounded-xl bg-slate-100 px-3 py-2.5 outline-none"
        />
        <button className="rounded-xl bg-brand px-4 font-semibold text-white active:opacity-80">Add</button>
      </form>
      <Scroll>
        <ul className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70">
          {notes?.map((note) => (
            <li key={note.id} className="border-b border-slate-100 last:border-0">
              {/* Swipe left to delete; in "Everyone" you can only delete your own. */}
              <SwipeRow actions={isMine(note) ? [{ label: "Delete", tone: "destructive", onAction: () => removeNote(space, note) }] : []}>
                <button onClick={() => isMine(note) && toggleNote(space, note)} className="flex w-full items-center gap-3 bg-white px-4 py-3 text-left">
                  <span className={`size-5 shrink-0 rounded-full border-2 ${note.done ? "border-brand bg-brand" : "border-slate-300"}`} />
                  <span className={`flex-1 ${note.done ? "text-slate-400 line-through" : ""}`}>{note.text}</span>
                  {space === "board" && <span className="text-xs text-slate-400">{author(note)}</span>}
                </button>
              </SwipeRow>
            </li>
          ))}
        </ul>
        {notes?.length === 0 && <p className="pt-10 text-center text-slate-400">Nothing here yet</p>}
      </Scroll>
    </Screen>
  );
}
