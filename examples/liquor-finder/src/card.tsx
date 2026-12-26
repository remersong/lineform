import type { CardProps, Doc } from "@lineform/card";

// The library card: the stores from your last search on a real map (OpenStreetMap tiles).
type Place = { name: string; km: number; lat: number; lon: number };
type Search = { where: string; center?: { lat: number; lon: number }; nearest: Place[] };

const ZOOM = 14;
const TILE = 256;
/** A point in world pixels at ZOOM (Web Mercator). */
function project(lat: number, lon: number) {
  const scale = TILE * 2 ** ZOOM;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * scale, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale };
}
const distance = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

export default function Card({ data, size }: CardProps<{ last: Doc<Search> | null }>) {
  const last = data.last;
  const [w, h] = size === "wide" ? [350, 236] : [167, 196];
  if (!last?.center || !last.nearest?.length) {
    return (
      <div className="flex h-full flex-col justify-end bg-gradient-to-br from-violet-500 to-violet-800 p-4 text-white">
        <span className="text-4xl">🍷</span>
        <p className="mt-2 text-lg font-bold leading-tight">Find a bottle shop</p>
        <p className="pr-[var(--lineform-card-notch)] text-[13px] opacity-85">Near you, or anywhere.</p>
      </div>
    );
  }
  const c = project(last.center.lat, last.center.lon);
  const left = c.x - w / 2, top = c.y - h / 2;
  const tiles: { x: number; y: number }[] = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + w) / TILE); x++)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + h) / TILE); y++) tiles.push({ x, y });
  const nearest = last.nearest[0]!;
  return (
    <div className="relative h-full overflow-hidden bg-[#e8e4dc]">
      {tiles.map((t) => (
        <img key={`${t.x}-${t.y}`} src={`https://tile.openstreetmap.org/${ZOOM}/${t.x}/${t.y}.png`} alt="" className="absolute max-w-none saturate-[0.6]" style={{ left: t.x * TILE - left, top: t.y * TILE - top, width: TILE, height: TILE }} />
      ))}
      {last.nearest.map((p, i) => {
        const at = project(p.lat, p.lon);
        return (
          <span
            key={i}
            className={`absolute grid -translate-x-1/2 -translate-y-full place-items-center rounded-full rounded-br-none rotate-45 border-2 border-white bg-violet-600 shadow ${i === 0 ? "size-6" : "size-4 opacity-80"}`}
            style={{ left: at.x - left, top: at.y - top }}
          />
        );
      })}
      {last.where === "you" && <span className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-500 shadow" style={{ left: w / 2, top: h / 2 }} />}
      <div className="absolute bottom-2 left-2 right-[var(--lineform-card-notch)] rounded-2xl bg-white/95 px-3 py-2 shadow-lg">
        <p className="truncate text-[13px] font-bold text-zinc-900">{nearest.name}</p>
        <p className="text-[11px] text-zinc-500">
          {distance(nearest.km)} · {last.nearest.length} nearby
        </p>
      </div>
      <span className="absolute top-1 right-1.5 text-[8px] text-zinc-600/80">© OpenStreetMap</span>
    </div>
  );
}
