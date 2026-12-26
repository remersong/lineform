import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { useState } from "react";

// Finds the nearest liquor stores to you or to a place you type, using OpenStreetMap (free, no key):
// Nominatim turns a place into coordinates, Overpass finds shops tagged shop=alcohol around them.
// Both hosts are declared in lineform.json "connects"; location is declared in "device".

type Point = { lat: number; lon: number };
type Store = Point & { id: number; name: string; address: string; km: number };

function distanceKm(a: Point, b: Point) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

async function geocode(place: string): Promise<Point & { label: string }> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place)}`);
  const [hit] = (await res.json()) as { lat: string; lon: string; display_name: string }[];
  if (!hit) throw new Error(`Couldn't find "${place}"`);
  return { lat: Number(hit.lat), lon: Number(hit.lon), label: hit.display_name };
}

async function storesNear(at: Point): Promise<Store[]> {
  const query = `[out:json][timeout:15];nwr(around:8000,${at.lat},${at.lon})[shop~"^(alcohol|wine|beverages)$"];out center 40;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: query }) });
  if (!res.ok) throw new Error("The store lookup is busy; try again in a moment");
  const json = (await res.json()) as {
    elements: { id: number; lat?: number; lon?: number; center?: Point; tags?: Record<string, string> }[];
  };
  return json.elements
    .map((e) => {
      const p = { lat: e.lat ?? e.center?.lat ?? 0, lon: e.lon ?? e.center?.lon ?? 0 };
      const t = e.tags ?? {};
      const address = [t["addr:housenumber"], t["addr:street"], t["addr:city"]].filter(Boolean).join(" ");
      return { id: e.id, ...p, name: t.name ?? "Liquor store", address, km: distanceKm(at, p) };
    })
    .sort((a, b) => a.km - b.km)
    .slice(0, 15);
}

export function App() {
  const { ready, error } = useLineform();
  const [place, setPlace] = useState("");
  const [where, setWhere] = useState<string | null>(null);
  const [stores, setStores] = useState<Store[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (error) return <p className="p-6 text-red-700">{error.message}</p>;
  if (!ready) return <p className="p-6 text-slate-500">Loading…</p>;

  async function search(find: () => Promise<Point & { label: string }>) {
    setBusy(true);
    setProblem(null);
    try {
      const at = await find();
      setWhere(at.label);
      const found = await storesNear(at);
      setStores(found);
      // Remembered for the library card: the nearest few from your last search.
      void lineform.data
        .set("searches", "last", {
          where: at.label,
          at: new Date().toISOString(),
          center: { lat: at.lat, lon: at.lon },
          nearest: found.slice(0, 6).map((s) => ({ name: s.name, km: s.km, lat: s.lat, lon: s.lon })),
        })
        .catch(() => {});
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const nearMe = () =>
    search(async () => {
      const here = await lineform.location.get();
      return { lat: here.latitude, lon: here.longitude, label: "you" };
    });

  return (
    <main className="mx-auto max-w-md space-y-4 p-4 pt-[max(1rem,env(safe-area-inset-top))] text-slate-900">
      <h1 className="text-2xl font-semibold">Liquor Finder</h1>
      <button onClick={nearMe} disabled={busy} className="w-full rounded-xl bg-violet-600 px-4 py-3 font-medium text-white disabled:opacity-50">
        Near me
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (place.trim()) search(() => geocode(place.trim()));
        }}
        className="flex gap-2"
      >
        <input
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          placeholder="Or near a place or address"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2"
        />
        <button disabled={busy} className="rounded-xl border border-slate-300 px-4 py-2 font-medium disabled:opacity-50">
          Search
        </button>
      </form>
      {busy && <p className="text-slate-500">Looking…</p>}
      {problem && <p className="text-red-700">{problem}</p>}
      {stores && !busy && (
        <section className="space-y-2">
          <p className="truncate text-sm text-slate-500">Nearest to {where}</p>
          {stores.length === 0 && <p className="text-slate-500">None within 8 km.</p>}
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200">
            {stores.map((s) => (
              <li key={s.id} className="flex items-baseline gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{s.name}</p>
                  {s.address && <p className="truncate text-sm text-slate-500">{s.address}</p>}
                </div>
                <span className="shrink-0 text-sm text-slate-600">{s.km < 1 ? `${Math.round(s.km * 1000)} m` : `${s.km.toFixed(1)} km`}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-400">Store data © OpenStreetMap contributors</p>
        </section>
      )}
    </main>
  );
}
