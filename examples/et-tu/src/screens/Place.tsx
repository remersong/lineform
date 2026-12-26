// One place: how to get there, how to order, and what friends made of it.
import { lineform } from "@lineform/sdk";
import { useToast } from "@lineform/ui";
import { Bookmark, Globe, MapPin, ShoppingBag, UtensilsCrossed } from "lucide-react";
import { useState } from "react";
import { useNav } from "../App";
import { useEtTu, verdict, type Listed } from "../data";
import { howFar, mapsLink, samePlace, type PlaceRef } from "../places";
import { Button, Chip, Face, first, openLink, Score, when } from "../ui";
import { closing } from "./Find";

export const refOf = (p: PlaceRef): PlaceRef => ({ id: p.id, name: p.name, ...(p.address && { address: p.address }), ...(p.lat != null && { lat: p.lat, lon: p.lon }) });

export function PlacePage({ place, listed: given }: { place: PlaceRef; listed?: Listed }) {
  const store = useEtTu();
  const { open, close, finder } = useNav();
  const toast = useToast();
  const [planning, setPlanning] = useState(false);
  const known = store.known(place);
  // Opened from the feed: if the last search found it too, use its hours and links.
  const hit = [...(finder.found?.open ?? []), ...(finder.found?.unknown ?? [])].find((p) => samePlace(p, place));
  const p = given ?? (hit && { ...hit, known });
  const saved = store.saved.some((s) => samePlace(s.place, place));
  const ref = refOf(place);
  const c = p && closing(p);
  const links = [
    { label: "Maps", icon: MapPin, url: p?.maps ?? mapsLink(place) },
    { label: "Order", icon: ShoppingBag, url: p?.order },
    { label: "Menu", icon: UtensilsCrossed, url: p?.menu },
    { label: "Website", icon: Globe, url: p?.website },
  ].filter((l): l is typeof l & { url: string } => !!l.url);

  return (
    <div className="px-5 pb-10 pt-2">
      <div className="flex items-start gap-3" style={{ paddingRight: "var(--lineform-capsule-width, 0px)" }}>
        <h2 className="flex-1 font-fat text-[32px] leading-[1.06]">{place.name}</h2>
        <button
          aria-label={saved ? "Saved for later" : "Save for later"}
          aria-pressed={saved}
          onClick={() => {
            lineform.haptics.impact("light");
            void store.save(ref, !saved);
            toast(saved ? "Removed from your list" : "Saved to your list");
          }}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-ink/8 active:scale-95"
        >
          <Bookmark size={21} strokeWidth={2.5} fill={saved ? "currentColor" : "none"} />
        </button>
      </div>
      {place.address && <p className="mt-1.5 select-text text-[16px] text-ink/75">{place.address}</p>}
      {p && c && (
        <p className="mt-1 text-[16px] font-semibold">
          {howFar(p.meters)}. <span className={c.urgent ? "text-tomato" : ""}>{c.text}.</span>
        </p>
      )}
      {p?.phone && <p className="mt-1 select-text text-[16px] text-ink/75">{p.phone.split(";")[0]}</p>}

      <div className="mt-5 grid gap-2" style={{ gridTemplateColumns: `repeat(${links.length}, 1fr)` }}>
        {links.map((l, i) => (
          <button key={l.label} onClick={() => openLink(l.url)} className={`flex h-[70px] flex-col items-center justify-center gap-1.5 rounded-[18px] text-[14.5px] font-bold transition-transform active:scale-[0.97] ${i === 0 ? "bg-ink text-white" : "bg-ink/9"}`}>
            <l.icon size={21} strokeWidth={2.4} />
            {l.label}
          </button>
        ))}
      </div>

      <div className="mt-2 flex gap-2">
        <Button kind="soft" className="flex-1" onClick={() => open({ kind: "log", place: ref })}>Log a wrap</Button>
        <Button kind="soft" className="flex-1" onClick={() => setPlanning(!planning)}>Who’s in?</Button>
      </div>
      {planning && (
        <PlanRun
          onPick={(at) => {
            lineform.haptics.notification("success");
            void store.startRun(ref, at);
            close();
            toast("Your friends can see it now");
          }}
        />
      )}

      {known.average != null ? (
        <section className="mt-8">
          <h3 className="flex items-baseline gap-2 font-fat text-[22px]">
            <Score value={known.average} size={30} /> {verdict(Math.round(known.average * 2) / 2)}
          </h3>
          <ul className="mt-3">
            {known.wraps.slice(0, 12).map((w) => (
              <li key={w.id}>
                <button onClick={() => open({ kind: "thread", wrap: w })} className="flex w-full items-center gap-3 border-t border-ink/10 py-3 text-left active:opacity-60">
                  <Face person={store.person(w.ownerId)} size={34} score={w.score} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-bold">{first(store.person(w.ownerId))} <span className="font-medium text-ink/65">{when(w.at)}</span></span>
                    {w.text && <span className="line-clamp-2 block text-[15.5px] text-ink/80">{w.text}</span>}
                  </span>
                  <Score value={w.score} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="mt-8 rounded-[20px] bg-romaine/60 p-5">
          <h3 className="font-fat text-[21px] leading-tight">Do they have a chicken Caesar wrap?</h3>
          <p className="mt-1.5 text-[15.5px] leading-snug text-ink/80">{known.hasnt ? "A friend says no, so it’s hidden from the list." : known.has ? "A friend says yes. Nobody’s rated it yet." : `${p?.why ?? "We’re not sure"}. If you know, tell your friends.`}</p>
          <div className="mt-3.5 flex gap-2">
            <Chip on={known.has} onClick={() => void store.report(ref, known.has ? null : true)}>Yes, they do</Chip>
            <Chip
              on={known.hasnt}
              tone="tomato"
              onClick={() => {
                void store.report(ref, known.hasnt ? null : false);
                if (!known.hasnt) {
                  close();
                  toast(`${place.name} hidden`, { action: { label: "Undo", onAction: () => void store.report(ref, null) } });
                }
              }}
            >
              No, hide it
            </Chip>
          </div>
        </section>
      )}
    </div>
  );
}

/** Now, or one of the next few half hours. */
function PlanRun({ onPick }: { onPick: (iso: string) => void }) {
  const half = 30 * 60_000;
  const next = Math.ceil((Date.now() + 10 * 60_000) / half) * half;
  const times = [Date.now(), next, next + half, next + 2 * half, next + 3 * half];
  return (
    <div className="mt-4">
      <p className="text-[16px] font-semibold">When are you going?</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {times.map((t, i) => <Chip key={i} on={false} onClick={() => onPick(new Date(t).toISOString())}>{i ? new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Now"}</Chip>)}
      </div>
    </div>
  );
}
