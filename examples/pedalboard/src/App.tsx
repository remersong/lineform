import { lineform, type Doc } from "@lineform/sdk";
import { useQuery } from "@lineform/sdk/react";
import { Segmented, Sheet } from "@lineform/ui";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Focus } from "./Focus";
import "./font.css";
import { Maker } from "./Maker";
import { Metals, PedalArt } from "./PedalArt";
import { blank, BOX, said, settingOf, type Pedal, type Setting, type Song } from "./pedals";

export function App() {
  const pedalList = useQuery<Pedal>("pedals", { orderBy: "order", limit: 100 });
  const songList = useQuery<Song>("songs", { orderBy: "order", limit: 100 });
  const pedals = pedalList.data ?? [];
  const songs = songList.data ?? [];
  const [songId, setSongId] = useState<string | null>(null);
  const [view, setView] = useState<"board" | "list">("board");
  const [openId, setOpenId] = useState<string | null>(null);
  const [making, setMaking] = useState<Doc<Pedal> | "new" | null>(null);
  const [naming, setNaming] = useState<Doc<Song> | "new" | null>(null);
  const [failed, setFailed] = useState(false);
  const at = Math.max(0, songs.findIndex((s) => s.id === songId));
  const song = songs[at];
  // What's on screen for this song. It's ahead of what's saved while a dial is turning.
  const [settings, setSettings] = useState<Song["settings"]>({});
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!song || shown.current === song.id) return;
    shown.current = song.id;
    setSettings(song.settings ?? {});
  }, [song]);
  const now = { name: "", order: 0, settings } satisfies Song;
  const open = pedals.find((p) => p.id === openId);

  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  function change(id: string, next: Setting, done: boolean) {
    const all = { ...settings, [id]: next };
    setSettings(all);
    if (done && song) void attempt(() => lineform.data.update<Song>("songs", song.id, { settings: all }));
  }
  function keep(p: Pedal) {
    const was = making;
    setMaking(null);
    lineform.haptics.notification("success");
    void attempt(async () => {
      if (was !== "new" && was) {
        const { name, order, size, controls, paint, ink, finish, art, lettering, knobs, light } = p;
        return lineform.data.update<Pedal>("pedals", was.id, { name, order, size, controls, paint, ink, finish, art, lettering, knobs, light });
      }
      await lineform.data.insert<Pedal>("pedals", { ...p, order: Math.max(-1, ...pedals.map((x) => x.order)) + 1 });
      if (!songs.length) await lineform.data.insert<Song>("songs", { name: "First song", order: 0, settings: {} });
    });
  }
  async function remove(p: Doc<Pedal>) {
    const buttonId = await lineform.ui.dialog({ kind: "sheet", title: `Delete ${p.name}?`, message: "Its settings go from every song.", buttons: [{ id: "yes", label: "Delete", style: "destructive" }, { id: "no", label: "Keep it", style: "cancel" }] });
    if (buttonId !== "yes") return;
    setMaking(null);
    setOpenId(null);
    void attempt(() => lineform.data.remove("pedals", p.id));
  }
  if (pedalList.error || songList.error) return <p className="grid h-dvh place-items-center p-8 text-center text-[18px]">Your board didn’t load. Close Pedalboard and open it again.</p>;
  if (!pedalList.data || !songList.data) return null;
  const maker = making && <Maker start={making === "new" ? blank(0) : making} isNew={making === "new"} onSave={keep} onClose={() => setMaking(null)} onDelete={() => making !== "new" && void remove(making)} />;
  if (!pedals.length)
    return (
      <div className="board grid h-dvh place-items-center">
        <Metals />
        <div className="mx-8 bg-white p-6 text-center">
          <h1 className="text-[26px] leading-tight">Put your pedals on the board</h1>
          <p className="pb-5 pt-2 text-[17px] font-normal">Copy each one you own, then save where its dials go for every song.</p>
          <button onClick={() => setMaking("new")} className="h-[52px] w-full rounded-[10px] bg-[#17181a] text-[18px] text-white">Add a pedal</button>
        </div>
        {maker}
      </div>
    );
  return (
    <div className="flex h-dvh select-none flex-col overflow-hidden bg-white" style={{ paddingTop: "var(--lineform-safe-top, env(safe-area-inset-top))" }}>
      <Metals />
      <nav aria-label="Songs" className="flex h-[62px] shrink-0 items-center gap-2 overflow-x-auto pl-3 [scrollbar-width:none]" style={{ marginRight: "var(--lineform-capsule-width, 0px)" }}>
        {songs.map((s, i) => (
          <button key={s.id} aria-current={i === at} onClick={() => (i === at ? setNaming(s) : (lineform.haptics.impact("medium"), setSongId(s.id)))} className="h-11 shrink-0 bg-[#e6e9eb] px-3.5 font-hand text-[25px] leading-none aria-[current=true]:bg-[#17181a] aria-[current=true]:text-white" style={{ transform: `rotate(${[-1.2, 0.9, -0.5][i % 3]}deg)` }}>{s.name}</button>
        ))}
        <button onClick={() => setNaming("new")} aria-label="Add a song" className="grid size-11 shrink-0 place-items-center active:opacity-50"><Plus strokeWidth={2.6} /></button>
      </nav>
      {failed && <p role="alert" className="px-4 pb-2 text-[16px] text-[#c3210f]">That change didn’t save. Check your connection.</p>}
      {view === "board" ? (
        <main className="board min-h-0 flex-1 overflow-y-auto">
          <div className="flex min-h-full flex-wrap content-center items-center justify-center gap-x-[1.5%] gap-y-4 px-2 py-5">
            {pedals.map((p) => (
              <button key={p.id} aria-label={`${p.name}, ${settingOf(now, p.id).on ? "on" : "off"}. Open`} onClick={() => (lineform.haptics.impact("light"), setOpenId(p.id))} className="active:brightness-90" style={{ width: `min(${((BOX[p.size].w + 8) / 232) * 100}%, ${(BOX[p.size].w + 8) * 2.6}px)` }}>
                <PedalArt pedal={p} setting={settingOf(now, p.id)} className="w-full" />
              </button>
            ))}
          </div>
        </main>
      ) : (
        <List pedals={pedals} song={{ ...now, note: song?.note }} before={at > 0 ? songs[at - 1] : undefined} onOpen={setOpenId} />
      )}
      <div className="flex shrink-0 items-center gap-3 px-3 pt-2.5" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <div className="flex-1"><Segmented label="View" value={view} onChange={setView} options={[{ value: "board", label: "Board" }, { value: "list", label: "List" }]} /></div>
        <button onClick={() => setMaking("new")} className="btn">Add a pedal</button>
      </div>
      {open && <Focus pedal={open} setting={settingOf(now, open.id)} song={song?.name ?? ""} onChange={(s, done) => change(open.id, s, done)} onClose={() => setOpenId(null)} onEdit={() => setMaking(open)} onMove={(by) => setOpenId(pedals[(pedals.indexOf(open) + by + pedals.length) % pedals.length]!.id)} />}
      {maker}
      <Sheet open={!!naming} onClose={() => setNaming(null)} detents={[0.62]} label="Song">
        {naming && <SongForm key={naming === "new" ? "new" : naming.id} song={naming === "new" ? null : naming} copying={song?.name} onSave={(name, note) => {
          const was = naming;
          setNaming(null);
          void attempt(async () => {
            if (was !== "new") return lineform.data.update<Song>("songs", was.id, { name, note });
            const made = await lineform.data.insert<Song>("songs", { name, note, order: Math.max(-1, ...songs.map((s) => s.order)) + 1, settings });
            setSongId(made.id);
          });
        }} onDelete={async () => {
          if (naming === "new") return;
          const buttonId = await lineform.ui.dialog({ kind: "sheet", title: `Delete ${naming.name}?`, message: "Its settings go too. Your pedals stay.", buttons: [{ id: "yes", label: "Delete", style: "destructive" }, { id: "no", label: "Keep it", style: "cancel" }] });
          if (buttonId !== "yes") return;
          setNaming(null);
          setSongId(null);
          void attempt(() => lineform.data.remove("songs", naming.id));
        }} />}
      </Sheet>
    </div>
  );
}

/** Everything written out, to read from the floor. Anything that has to be moved since the last song is marked. */
function List({ pedals, song, before, onOpen }: { pedals: Doc<Pedal>[]; song: Song; before?: Song; onOpen: (id: string) => void }) {
  const moves = pedals.map((p) => {
    const [a, b] = [settingOf(song, p.id), settingOf(before, p.id)];
    return { p, a, b, foot: !!before && a.on !== b.on, dials: p.controls.map((c) => ({ c, is: said(a, c), was: said(b, c) })) };
  });
  const count = before ? moves.reduce((n, m) => n + Number(m.foot) + m.dials.filter((d) => d.is !== d.was).length, 0) : 0;
  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
      {song.note && <p className="pt-2 text-[17px]">{song.note}</p>}
      {before && <p className="pt-1 text-[16px] font-normal">{count ? <><b className="mark">{count} {count === 1 ? "change" : "changes"}</b> after {before.name}</> : `Nothing to change after ${before.name}`}</p>}
      {moves.map(({ p, a, foot, dials }) => (
        <button key={p.id} onClick={() => onOpen(p.id)} className="flex w-full gap-3 border-b-2 border-[#d6dadd] py-3 text-left active:opacity-60">
          <span className="mt-0.5 h-12 w-2.5 shrink-0" style={{ background: p.paint, boxShadow: "inset 0 0 0 1px #0003" }} />
          <span className="min-w-0 flex-1">
            <span className="flex justify-between text-[20px] leading-tight"><span className="truncate">{p.name}</span><span className={foot ? "mark" : a.on ? "" : "font-normal text-[#6a7177]"}>{a.on ? "On" : "Off"}</span></span>
            <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[17px]">
              {dials.map(({ c, is, was }) => <span key={c.id}><span className="font-normal">{c.label}</span> <span className={`tabular-nums ${before && is !== was ? "mark" : ""}`}>{is}</span></span>)}
            </span>
          </span>
        </button>
      ))}
    </main>
  );
}
function SongForm({ song, copying, onSave, onDelete }: { song: Doc<Song> | null; copying?: string; onSave: (name: string, note: string) => void; onDelete: () => void }) {
  const [name, setName] = useState(song?.name ?? "");
  const [note, setNote] = useState(song?.note ?? "");
  return (
    <form onSubmit={(e) => (e.preventDefault(), name.trim() && onSave(name.trim(), note.trim()))} className="flex flex-col gap-4 px-5 pt-2">
      <label className="text-[15px]">Song<input autoFocus={!song} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="field mt-1" /></label>
      <label className="text-[15px]">Note<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Neck pickup, capo 2" className="field mt-1" /></label>
      {!song && copying && <p className="text-[16px] font-normal">Starts with the settings from {copying}.</p>}
      <button disabled={!name.trim()} className="h-[52px] rounded-[10px] bg-[#17181a] text-[18px] text-white disabled:opacity-35">{song ? "Save" : "Add song"}</button>
      {song && <button type="button" onClick={onDelete} className="btn text-[#c3210f]">Delete song</button>}
    </form>
  );
}
