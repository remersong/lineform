import { type CardProps, type Doc } from "@lineform/card";
import "./font.css";
import { Metals, PedalArt } from "./PedalArt";
import { BOX, settingOf, type Pedal, type Song } from "./pedals";

// The board as you left it, with the song on tape.
export default function Card({ data, size }: CardProps<{ pedals: Doc<Pedal>[] | null; songs: Doc<Song>[] | null }>) {
  const song = data.songs?.[0];
  const wide = size === "wide";
  // As many as fit across, in order.
  let room = wide ? 250 : 125;
  const fits = (data.pedals ?? []).filter((p) => (room -= BOX[p.size].w + 8) >= 0);
  return (
    <div className="board relative size-full overflow-hidden">
      <Metals />
      <div className={`flex items-start justify-center gap-1 ${wide ? "pt-3" : "pt-2.5"}`}>
        {fits.map((p) => <PedalArt key={p.id} pedal={p} setting={settingOf(song, p.id)} style={{ width: (BOX[p.size].w + 8) * (wide ? 1.42 : 1.3), flexShrink: 0 }} />)}
      </div>
      <p className="absolute left-0 truncate bg-white font-hand leading-none text-[#17181a]" style={{ bottom: wide ? 14 : 11, fontSize: wide ? 27 : 21, padding: "6px 12px", maxWidth: "calc(100% - var(--lineform-card-notch, 52px) - 8px)" }}>{song?.name ?? "No songs yet"}</p>
    </div>
  );
}
