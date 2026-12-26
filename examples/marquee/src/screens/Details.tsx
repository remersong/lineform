// The extras on a title, as a line of quiet buttons: who you're watching with, where it's on, a note, and pausing. Each
// says what's set, or offers to set it.
import type { Doc } from "@lineform/sdk";
import { lineform } from "@lineform/sdk";
import { Sheet, useToast } from "@lineform/ui";
import { Pause, Play, StickyNote, Tv, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useMarquee } from "../App";
import { channelsOf, moveTo, peopleOf, shelfOf, updateEntry, type Entry } from "../data";
import { Chip, GoldButton } from "../ui";

export function Extras({ e }: { e: Doc<Entry> }) {
  const [editing, setEditing] = useState<"people" | "channel" | "notes" | null>(null);
  const toast = useToast();
  const failed = (x: Error) => toast(x.message);
  const save = (patch: Partial<Entry>) => void updateEntry(e, patch).catch(failed);
  const close = () => setEditing(null);
  const paused = e.list === "paused";
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Pill icon={<Users size={16} />} set={!!e.people?.length} onClick={() => setEditing("people")}>{e.people?.length ? `With ${e.people.join(", ")}` : "Watching with"}</Pill>
        <Pill icon={<Tv size={16} />} set={!!e.channel} onClick={() => setEditing("channel")}>{e.channel || "Channel"}</Pill>
        {!e.notes && <Pill icon={<StickyNote size={16} />} set={false} onClick={() => setEditing("notes")}>Note</Pill>}
        {shelfOf(e) === "watching" && (
          <Pill
            icon={paused ? <Play size={16} /> : <Pause size={16} />}
            set={false}
            onClick={() => {
              lineform.haptics.impact("light");
              void moveTo(e, paused ? "watching" : "paused").catch(failed);
              toast(paused ? "Back in Up next" : "Paused. It's at the end of Watching.");
            }}
          >
            {paused ? "Resume" : "Pause"}
          </Pill>
        )}
      </div>
      {e.notes && (
        <button aria-label="Edit note" onClick={() => setEditing("notes")} className="mt-3 block w-full border-l-2 border-gold/60 py-0.5 pl-3 text-left text-[15px] leading-snug whitespace-pre-wrap text-white/80 active:opacity-70">
          {e.notes}
        </button>
      )}
      <PeopleSheet open={editing === "people"} value={e.people ?? []} onClose={close} onChange={(people) => save({ people })} />
      <ChannelSheet open={editing === "channel"} value={e.channel ?? null} onClose={close} onPick={(channel) => (close(), save({ channel }))} />
      <NoteSheet open={editing === "notes"} value={e.notes ?? ""} onClose={close} onSave={(n) => (close(), save({ notes: n || null }))} />
    </div>
  );
}

function Pill({ icon, set, onClick, children }: { icon: ReactNode; set: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button onClick={onClick} className={`flex h-10 max-w-full items-center gap-2 rounded-full bg-card px-3.5 text-[14.5px] font-semibold active:bg-raise ${set ? "text-ink" : "text-muted"}`}>
      <span className={set ? "text-gold" : ""}>{icon}</span>
      <span className="truncate">{children}</span>
    </button>
  );
}

function Body({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col gap-4 px-5 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">
      <h2 className="text-[21px] font-bold">{title}</h2>
      {children}
    </div>
  );
}

/** One line to type something that isn't among the choices yet. */
function AddOne({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  const add = () => {
    if (!text.trim()) return;
    onAdd(text.trim().slice(0, 40));
    setText("");
  };
  return (
    <form onSubmit={(ev) => (ev.preventDefault(), add())} className="flex gap-2">
      <input value={text} onChange={(ev) => setText(ev.target.value)} placeholder={placeholder} autoCapitalize="words" enterKeyHint="done" className="h-12 min-w-0 flex-1 rounded-2xl bg-raise px-4 text-[17px] text-ink outline-none placeholder:text-muted" />
      <button type="submit" disabled={!text.trim()} className="h-12 rounded-2xl bg-raise px-5 text-[16px] font-semibold text-gold disabled:text-muted">
        Add
      </button>
    </form>
  );
}

function PeopleSheet({ open, value, onClose, onChange }: { open: boolean; value: string[]; onClose: () => void; onChange: (people: string[]) => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={[0.62]} label="Watching with">
      <PeopleForm value={value} onClose={onClose} onChange={onChange} />
    </Sheet>
  );
}
function PeopleForm({ value, onClose, onChange }: { value: string[]; onClose: () => void; onChange: (people: string[]) => void }) {
  const { entries, prefs, change } = useMarquee();
  // The order is set when the sheet opens, so names stay put while you tap them; someone new goes first.
  const [known, setKnown] = useState(() => [...new Set([...peopleOf(entries.items ?? [], prefs.people), ...value])]);
  const toggle = (p: string) => onChange(value.includes(p) ? value.filter((x) => x !== p) : [...value, p]);
  const add = (name: string) => {
    const same = known.find((p) => p.toLowerCase() === name.toLowerCase()) ?? name;
    if (!known.includes(same)) {
      setKnown([same, ...known]);
      change({ people: [...(prefs.people ?? []), same] });
    }
    if (!value.includes(same)) onChange([...value, same]);
  };
  return (
      <Body title="Who are you watching with?">
        <AddOne placeholder="Someone new" onAdd={add} />
        <div className="flex min-h-0 flex-1 flex-wrap content-start gap-2 overflow-y-auto">
          {known.map((p) => (
            <Chip key={p} on={value.includes(p)} onClick={() => toggle(p)}>
              {p}
            </Chip>
          ))}
        </div>
        <GoldButton onClick={onClose}>Done</GoldButton>
      </Body>
  );
}

function ChannelSheet({ open, value, onClose, onPick }: { open: boolean; value: string | null; onClose: () => void; onPick: (c: string | null) => void }) {
  const { entries } = useMarquee();
  return (
    <Sheet open={open} onClose={onClose} detents={[0.62]} label="Channel">
      <Body title="Where is it on?">
        <AddOne placeholder="Another channel" onAdd={onPick} />
        <div className="flex min-h-0 flex-1 flex-wrap content-start gap-2 overflow-y-auto">
          {channelsOf(entries.items ?? []).map((c) => (
            <Chip key={c} on={c === value} onClick={() => onPick(c === value ? null : c)}>
              {c}
            </Chip>
          ))}
        </div>
      </Body>
    </Sheet>
  );
}

function NoteSheet({ open, value, onClose, onSave }: { open: boolean; value: string; onClose: () => void; onSave: (text: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} detents={[0.6]} label="Note">
      <NoteForm value={value} onSave={onSave} />
    </Sheet>
  );
}
function NoteForm({ value, onSave }: { value: string; onSave: (text: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <Body title="Note">
      <GoldButton onClick={() => onSave(text.trim())}>Save</GoldButton>
      <textarea value={text} onChange={(ev) => setText(ev.target.value)} maxLength={1000} placeholder="Who recommended it, when it's back, anything" className="min-h-0 flex-1 resize-none rounded-2xl bg-raise p-4 text-[17px] leading-relaxed text-ink outline-none placeholder:text-muted" />
    </Body>
  );
}
