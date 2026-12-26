// Finding chicken Caesar wraps. Two sources, same result:
//  - Google Places, if the app's owner added a key (Connections, "places"): knows menus and live hours.
//  - OpenStreetMap otherwise: free, but it lists places and hours, not dishes, so each spot carries how likely it is.
// What friends logged or reported beats both (see `withIntel`).
import { lineform } from "@lineform/sdk";
import { clockIn, status, type Clock } from "./hours";

export type Point = { lat: number; lon: number };
/** The part of a place that's saved with a wrap. Places typed by hand have no position. */
export type PlaceRef = { id: string; name: string; address?: string; lat?: number; lon?: number };
/** 3: they serve it. 2: good chance. 1: maybe. */
export type Odds = 1 | 2 | 3;
export type Place = Required<Pick<PlaceRef, "id" | "name" | "lat" | "lon">> & {
  address?: string;
  meters: number;
  /** null when nobody has listed its hours. */
  open: boolean | null;
  closesIn: number | null;
  odds: Odds;
  why: string;
  website?: string;
  menu?: string;
  order?: string;
  phone?: string;
  maps: string;
};
export type Spot = Point & { label: string };
export type Found = { at: Spot; open: Place[]; unknown: Place[]; source: "google" | "osm"; /** It's a holiday there: listed hours may be wrong. */ holiday: boolean; when: number };

export function metersBetween(a: Point, b: Point) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(h));
}
const simple = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** The same shop, even if one came from Google and the other from OpenStreetMap or was typed in. */
export function samePlace(a: PlaceRef, b: PlaceRef) {
  if (a.id === b.id) return true;
  const [x, y] = [simple(a.name), simple(b.name)];
  if (!x || !y || !(x === y || (x.length > 4 && y.startsWith(x)) || (y.length > 4 && x.startsWith(y)))) return false;
  if (a.lat == null || b.lat == null) return x === y;
  return metersBetween(a as Point, b as Point) < 120;
}

const MILES = /^en-(US|GB)$|^my|^en-LR/.test(typeof navigator === "undefined" ? "en-US" : navigator.language);
/** Streets aren't straight lines: about a quarter longer, at 80 m a minute. */
export const walkMinutes = (meters: number) => Math.max(1, Math.round((meters * 1.25) / 80));
export function howFar(meters: number) {
  const walk = walkMinutes(meters);
  if (walk <= 35) return `${walk} min walk`;
  return MILES ? `${(meters / 1609).toFixed(meters < 16090 ? 1 : 0)} miles` : `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}
export function mapsLink(p: PlaceRef) {
  const q = [p.name, p.address].filter(Boolean).join(", ") + (p.address || p.lat == null ? "" : ` ${p.lat},${p.lon}`);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

// --- Where ---

type PhotonFeature = { properties: Record<string, string>; geometry: { coordinates: [number, number] } };
async function photon(path: string): Promise<PhotonFeature[]> {
  const res = await fetch(`https://photon.komoot.io${path}`);
  if (!res.ok) throw new Error("Place names aren't loading right now");
  return ((await res.json()) as { features: PhotonFeature[] }).features;
}
const uniq = (parts: (string | undefined)[]) => [...new Set(parts.filter((p): p is string => !!p))];
const street = (p: Record<string, string>) => (p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street);

export type Suggestion = Spot & { detail: string };
/** Places as you type: neighborhoods, addresses, towns. */
export async function suggest(text: string, near?: Point): Promise<Suggestion[]> {
  const bias = near ? `&lat=${near.lat.toFixed(2)}&lon=${near.lon.toFixed(2)}` : "";
  const seen = new Set<string>();
  return (await photon(`/api/?q=${encodeURIComponent(text)}&limit=8&lang=en${bias}`)).flatMap((f) => {
    const p = f.properties;
    const label = p.name ?? street(p) ?? p.city ?? "";
    const detail = uniq([p.name ? street(p) : undefined, p.district, p.city, p.state]).filter((d) => d !== label).slice(0, 2).join(", ");
    const key = `${label}|${detail}`;
    if (!label || seen.has(key)) return [];
    seen.add(key);
    return [{ label, detail, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }];
  });
}
const SOLD_AT = ["amenity:restaurant", "amenity:fast_food", "amenity:cafe", "amenity:pub", "amenity:bar", "amenity:fuel", "shop:deli", "shop:convenience", "shop:supermarket", "shop:bakery"];
/** Restaurants by name, for logging a wrap from somewhere the finder didn't list. */
export async function suggestShops(text: string, near?: Point): Promise<PlaceRef[]> {
  const bias = near ? `&lat=${near.lat}&lon=${near.lon}` : "";
  const found = await photon(`/api/?q=${encodeURIComponent(text)}&limit=20&lang=en${bias}${SOLD_AT.map((t) => `&osm_tag=${t}`).join("")}`);
  return found.flatMap((f) => {
    // A name match in another state is never what you meant.
    if (near && metersBetween(near, { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }) > 60_000) return [];
    const p = f.properties;
    if (!p.name) return [];
    const kind = { N: "n", W: "w", R: "r" }[p.osm_type ?? "N"] ?? "n";
    return [{ id: `osm-${kind}${p.osm_id}`, name: p.name, address: uniq([street(p), p.city]).join(", "), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] }];
  });
}
/** Where you are, called by its neighborhood. */
export async function here(): Promise<Spot> {
  const at = await lineform.location.get();
  const point = { lat: at.latitude, lon: at.longitude };
  const p = await photon(`/reverse?lat=${point.lat}&lon=${point.lon}&limit=1&lang=en`).then((f) => f[0]?.properties, () => undefined);
  return { ...point, label: (/community board/i.test(p?.locality ?? "") ? undefined : p?.locality) ?? p?.district ?? p?.city ?? "you" };
}

// --- Spots ---

// Chains whose menus list a chicken Caesar wrap (checked December 2026), and big ones that don't make one.
const SERVES = /^(just salad|saladworks|chopt)/i;
const DOESNT = /^(mcdonald|burger king|kfc|popeyes|five guys|shake shack|chipotle|taco bell|starbucks|dunkin|subway|panera|papa john|domino|pizza hut|little caesar|jersey mike|jimmy john|krispy|baskin|ben & jerry|halal guys)/i;
const NAME_HINT = /\b(salads?|wraps?|greens?)\b|saladworks|sweetgreen/i;
const DELI_HINT = /\b(deli|delicatessen|gourmet|bodega)\b/i;
const SANDWICH_HINT = /\b(sandwich(es)?|heroe?s?|subs|hoagies?|luncheonette)\b/i;
const DINER_HINT = /\bdiner\b/i;

function oddsFor(tags: Record<string, string>): { odds: Odds; why: string } | null {
  const name = tags.name ?? "";
  const cuisine = tags.cuisine ?? "";
  if (DOESNT.test(name)) return null;
  if (SERVES.test(name)) return { odds: 3, why: "On their menu" };
  if (NAME_HINT.test(name) || /salad|wrap/.test(cuisine)) return { odds: 2, why: "Good bet, they do salads" };
  if (tags.shop === "deli" || DELI_HINT.test(name) || /\bdeli\b/.test(cuisine)) return { odds: 2, why: "Good bet, it’s a deli" };
  if (DINER_HINT.test(name) || /diner/.test(cuisine)) return { odds: 2, why: "Good bet, it’s a diner" };
  if (SANDWICH_HINT.test(name) || /sandwich/.test(cuisine)) return { odds: 2, why: "Good bet, they do sandwiches" };
  if (/american|bagel|pizza/.test(cuisine)) return { odds: 1, why: "Maybe, check the menu" };
  return null;
}

type OsmElement = { type: string; id: number; lat?: number; lon?: number; center?: Point; tags: Record<string, string> };
const https = (u?: string) => (u ? (/^https?:\/\//i.test(u) ? u : `https://${u}`).split(";")[0]!.trim() : undefined);

async function osm(at: Point, radius: number, clock: Clock): Promise<Place[]> {
  const around = `(around:${radius},${at.lat},${at.lon})`;
  const query = `[out:json][timeout:15];(nwr${around}[amenity~"^(restaurant|fast_food|cafe)$"][cuisine~"salad|wrap|deli|sandwich|diner|american|bagel|pizza"][name];nwr${around}[amenity~"^(restaurant|fast_food|cafe)$"][name~"salad|wrap|green|deli|sandwich|diner|chopt|gourmet|hoagie|bodega",i];nwr${around}[shop=deli][name];);out center tags 400;`;
  const ask = () => fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(20_000) });
  let res = await ask();
  // The free server turns people away when it's busy; it usually has room a moment later.
  for (let i = 0; i < 2 && (res.status === 429 || res.status === 504); i++) {
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    res = await ask();
  }
  if (!res.ok) throw new Error("The map is busy. Give it a few seconds and try again.");
  const elements = ((await res.json()) as { elements: OsmElement[] }).elements;
  const out: Place[] = [];
  for (const e of elements) {
    const t = e.tags;
    const guess = oddsFor(t);
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    if (!guess || !t.name || lat == null || lon == null || t["disused:amenity"]) continue;
    const s = t.opening_hours ? status(t.opening_hours, clock) : null;
    if (s && !s.open) continue;
    const address = uniq([street({ housenumber: t["addr:housenumber"] ?? "", street: t["addr:street"] ?? "" }), t["addr:city"]]).join(", ") || undefined;
    const ref = { id: `osm-${e.type[0]}${e.id}`, name: t.name, lat, lon, address };
    if (out.some((p) => samePlace(p, ref))) continue;
    out.push({
      ...ref,
      ...guess,
      meters: metersBetween(at, ref),
      open: s ? true : null,
      closesIn: s?.closesIn ?? null,
      website: https(t.website ?? t["contact:website"]),
      menu: https(t["website:menu"] ?? t["menu:url"]),
      order: https(t["website:orders"] ?? t["website:order"]) ?? (/^just salad/i.test(t.name) ? "https://order.justsalad.com/" : undefined),
      phone: t.phone ?? t["contact:phone"],
      maps: mapsLink(ref),
    });
  }
  return out;
}

/** The time zone there, so looking up lunch in Chicago from New York doesn't use New York's clock. */
async function zoneAt(at: Point): Promise<string | undefined> {
  const mine = -new Date().getTimezoneOffset() / 60;
  if (Math.abs(at.lon / 15 - mine) < 0.45) return undefined;
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${at.lat.toFixed(1)}&longitude=${at.lon.toFixed(1)}&timezone=auto`, { signal: AbortSignal.timeout(4000) });
    return ((await res.json()) as { timezone?: string }).timezone;
  } catch {
    return undefined;
  }
}

type GooglePlace = {
  id: string;
  displayName?: { text: string };
  shortFormattedAddress?: string;
  location: { latitude: number; longitude: number };
  currentOpeningHours?: { openNow?: boolean; nextCloseTime?: string };
  websiteUri?: string;
  googleMapsUri?: string;
  nationalPhoneNumber?: string;
};
const FIELDS = ["id", "displayName", "shortFormattedAddress", "location", "currentOpeningHours", "websiteUri", "googleMapsUri", "nationalPhoneNumber"].map((f) => `places.${f}`).join(",");
let googleOff = false;

/** null when there's no key, so the caller uses OpenStreetMap. */
async function google(at: Point, radius: number): Promise<Place[] | null> {
  if (googleOff) return null;
  const res = await lineform.services.fetch("places", `/places:searchText?fields=${encodeURIComponent(FIELDS)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      textQuery: "chicken caesar wrap",
      openNow: true,
      pageSize: 20,
      rankPreference: "DISTANCE",
      locationBias: { circle: { center: { latitude: at.lat, longitude: at.lon }, radius } },
    }),
  });
  if (!res.ok) {
    googleOff = true;
    return null;
  }
  return (((await res.json()) as { places?: GooglePlace[] }).places ?? []).flatMap((g) => {
    const name = g.displayName?.text ?? "";
    if (!name || DOESNT.test(name)) return [];
    const ref = { id: `g-${g.id}`, name, lat: g.location.latitude, lon: g.location.longitude, address: g.shortFormattedAddress };
    const closes = g.currentOpeningHours?.nextCloseTime;
    return [{
      ...ref,
      meters: metersBetween(at, ref),
      open: g.currentOpeningHours?.openNow ?? null,
      closesIn: closes ? Math.round((Date.parse(closes) - Date.now()) / 60_000) : null,
      odds: (SERVES.test(name) ? 3 : 2) as Odds,
      why: SERVES.test(name) ? "On their menu" : "Good bet, Google matched it",
      website: g.websiteUri,
      phone: g.nationalPhoneNumber,
      maps: g.googleMapsUri ?? mapsLink(ref),
    }];
  });
}

const ENOUGH = 6;
/** Open spots near somewhere, looking further out until there are a few. */
export async function findWraps(at: Spot): Promise<Found> {
  let source: Found["source"] = "osm";
  let places: Place[] = [];
  const [zone, viaGoogle] = await Promise.all([zoneAt(at), google(at, 5000).catch(() => null)]);
  const clock = clockIn(zone);
  if (viaGoogle?.length) {
    source = "google";
    places = viaGoogle;
  } else {
    for (const radius of [1500, 5000, 16000]) {
      places = await osm(at, radius, clock);
      if (places.filter((p) => p.open && p.odds > 1).length >= ENOUGH) break;
    }
  }
  places.sort((a, b) => a.meters - b.meters);
  return { at, open: places.filter((p) => p.open), unknown: places.filter((p) => p.open === null), source, holiday: clock.holiday, when: Date.now() };
}
