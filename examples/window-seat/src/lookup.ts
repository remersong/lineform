// The two services this app talks to. Both are listed under "connects" in lineform.json, and nothing else can be reached.
//   adsbdb.com      a flight number to its two airports. It has no timetable, so people say when they leave.
//   open-meteo.com  clouds along the way, and what the clock says at each airport.
import type { Airport, Point } from "./sun";

export type Route = { code: string; from: Airport; to: Airport };
type AdsbAirport = { iata_code: string; municipality: string; latitude: number; longitude: number };

// The lookup refuses numbers as short as DL1, but knows them under the airline's longer code.
const LONG: Record<string, string> = { AA: "AAL", AC: "ACA", AF: "AFR", AS: "ASA", B6: "JBU", BA: "BAW", DL: "DAL", EK: "UAE", F9: "FFT", HA: "HAL", IB: "IBE", JL: "JAL", KL: "KLM", LH: "DLH", NH: "ANA", NK: "NKS", QF: "QFA", QR: "QTR", SQ: "SIA", TK: "THY", UA: "UAL", VS: "VIR", WN: "SWA" };

export async function routeOf(input: string): Promise<Route | null> {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const number = code.slice(2);
  const ask = LONG[code.slice(0, 2)] && /^\d{1,2}$/.test(number) ? LONG[code.slice(0, 2)]! + number : code;
  const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(ask)}`);
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error("Flight lookup isn’t answering");
  const r = ((await res.json()) as { response?: { flightroute?: { callsign_iata?: string; origin: AdsbAirport; destination: AdsbAirport } } }).response?.flightroute;
  if (!r) return null;
  const port = (a: AdsbAirport): Airport => ({ code: a.iata_code, city: a.municipality, lat: a.latitude, lon: a.longitude });
  return { code: r.callsign_iata || code, from: port(r.origin), to: port(r.destination) };
}

/** Hours ahead of London's winter clock at each place, or a guess from the map if the service is down. */
export async function clocksAt(points: Point[]): Promise<number[]> {
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${points.map((p) => p.lat.toFixed(2))}&longitude=${points.map((p) => p.lon.toFixed(2))}&current=cloud_cover&timezone=auto`);
    const all = (await res.json()) as { utc_offset_seconds: number }[];
    return points.map((_, i) => all[i]!.utc_offset_seconds / 3600);
  } catch {
    return points.map((p) => Math.round(p.lon / 15));
  }
}

/** High cloud, the kind above the wing, at a place and time. Null past the end of the forecast. */
export async function cloudAt(p: Point, ms: number): Promise<number | null> {
  const day = new Date(ms).toISOString().slice(0, 10);
  if (ms - Date.now() > 14 * 86_400_000 || ms < Date.now() - 86_400_000) return null;
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(2)}&longitude=${p.lon.toFixed(2)}&hourly=cloud_cover_high&timezone=GMT&start_date=${day}&end_date=${day}`);
    const { hourly } = (await res.json()) as { hourly: { cloud_cover_high: (number | null)[] } };
    return hourly.cloud_cover_high[new Date(ms).getUTCHours()] ?? null;
  } catch {
    return null;
  }
}

/** For flights the lookup doesn't know. */
export const AIRPORTS: Airport[] = (
  [
    ["AMS", "Amsterdam", 52.31, 4.76], ["ATL", "Atlanta", 33.64, -84.43], ["AUS", "Austin", 30.19, -97.67], ["BKK", "Bangkok", 13.69, 100.75], ["BCN", "Barcelona", 41.3, 2.08], ["BOS", "Boston", 42.36, -71.01],
    ["EZE", "Buenos Aires", -34.82, -58.54], ["CPT", "Cape Town", -33.97, 18.6], ["ORD", "Chicago", 41.98, -87.9], ["DFW", "Dallas", 32.9, -97.04], ["DEL", "Delhi", 28.57, 77.1], ["DEN", "Denver", 39.86, -104.67],
    ["DXB", "Dubai", 25.25, 55.36], ["DUB", "Dublin", 53.42, -6.27], ["HKG", "Hong Kong", 22.31, 113.91], ["HNL", "Honolulu", 21.32, -157.92], ["IST", "Istanbul", 41.28, 28.75], ["JNB", "Johannesburg", -26.14, 28.25],
    ["LAS", "Las Vegas", 36.08, -115.15], ["LIS", "Lisbon", 38.77, -9.13], ["LHR", "London", 51.47, -0.46], ["LAX", "Los Angeles", 33.94, -118.41], ["MAD", "Madrid", 40.47, -3.56], ["MEX", "Mexico City", 19.44, -99.07],
    ["MIA", "Miami", 25.79, -80.29], ["MSP", "Minneapolis", 44.88, -93.22], ["JFK", "New York", 40.64, -73.78], ["CDG", "Paris", 49.01, 2.55], ["PHL", "Philadelphia", 39.87, -75.24], ["PHX", "Phoenix", 33.43, -112.01],
    ["PDX", "Portland", 45.59, -122.6], ["KEF", "Reykjavik", 63.99, -22.61], ["GIG", "Rio de Janeiro", -22.81, -43.25], ["FCO", "Rome", 41.8, 12.25], ["SFO", "San Francisco", 37.62, -122.38], ["SEA", "Seattle", 47.45, -122.31],
    ["ICN", "Seoul", 37.46, 126.44], ["SIN", "Singapore", 1.36, 103.99], ["SYD", "Sydney", -33.95, 151.18], ["HND", "Tokyo", 35.55, 139.78], ["YYZ", "Toronto", 43.68, -79.63], ["IAD", "Washington", 38.95, -77.46],
  ] as const
).map(([code, city, lat, lon]) => ({ code, city, lat, lon }));
