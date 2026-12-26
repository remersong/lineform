// A person's wraps. On your own page you can dress yours.
import { lineform } from "@lineform/sdk";
import { useNav } from "../App";
import { TOPPERS, TORTILLAS, Wrap, type Topper, type Tortilla } from "../art";
import { useEtTu } from "../data";
import { mapsLink } from "../places";
import { Button, Chip, first, openLink, Score, when } from "../ui";

export function PersonPage({ id }: { id: string }) {
  const store = useEtTu();
  const { open } = useNav();
  const p = store.person(id);
  const wraps = store.wraps.filter((w) => w.ownerId === id);
  const average = wraps.length ? wraps.reduce((n, w) => n + w.score, 0) / wraps.length : null;
  const places = new Set(wraps.map((w) => w.place.name)).size;
  const spent = wraps.reduce((n, w) => n + (w.price ?? 0), 0);
  const dress = (look: Partial<typeof p.look>) => {
    lineform.haptics.selection();
    void store.dress({ ...p.look, ...look });
  };
  return (
    <div className="pb-10">
      <div className="flex flex-col items-center px-5 pt-3">
        <Wrap look={p.look} size={116} mood={average == null ? 0.7 : Math.max(0.6, average / 5)} crown={false} blinks />
        <h2 className="mt-4 font-fat text-[31px] leading-tight">{p.isYou ? "You" : p.name}</h2>
        <p className="mt-1 max-w-[320px] text-center text-[16.5px] leading-snug text-ink/80">
          {wraps.length === 0
            ? p.isYou ? "No wraps logged yet." : "Hasn’t logged a wrap yet."
            : `${wraps.length} ${wraps.length === 1 ? "wrap" : "wraps"} from ${places} ${places === 1 ? "place" : "places"}, ${average!.toFixed(1)} on average${p.isYou && spent > 0 ? `. That’s $${Math.round(spent)} in wraps` : ""}.`}
        </p>
      </div>
      {p.isYou && (
        <div className="mt-6 space-y-3" onPointerDown={(e) => e.stopPropagation()}>
          <div className="flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
            {(Object.keys(TORTILLAS) as Tortilla[]).map((t) => <Chip key={t} on={p.look.tortilla === t} onClick={() => dress({ tortilla: t })}><span className="mr-2 inline-block size-3.5 translate-y-[1.5px] rounded-full" style={{ background: TORTILLAS[t].base, boxShadow: "0 0 0 1.5px #17351f" }} />{TORTILLAS[t].name}</Chip>)}
          </div>
          <div className="flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
            {(Object.keys(TOPPERS) as Topper[]).map((t) => <Chip key={t} on={p.look.topper === t} onClick={() => dress({ topper: t })}>{TOPPERS[t]}</Chip>)}
          </div>
        </div>
      )}
      {p.isYou && store.saved.length > 0 && (
        <section className="mt-8 px-5">
          <h3 className="font-fat text-[22px]">Want to try</h3>
          <ul className="mt-1">
            {store.saved.map((s) => (
              <li key={s.id} className="flex items-center gap-3 border-b border-ink/10">
                <button onClick={() => open({ kind: "place", place: s.place })} className="min-h-14 min-w-0 flex-1 truncate text-left text-[17px] font-semibold active:opacity-60">{s.place.name}</button>
                <button onClick={() => openLink(mapsLink(s.place))} className="h-11 px-2 text-[15px] font-bold text-leaf active:opacity-60">Maps</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-8 px-5">
        {wraps.length > 0 && <h3 className="font-fat text-[22px]">{p.isYou ? "Your wraps" : `${first(p)}’s wraps`}</h3>}
        <ul className="mt-1">
          {wraps.map((w) => (
            <li key={w.id}>
              <button onClick={() => open({ kind: "thread", wrap: w })} className="flex min-h-[64px] w-full items-center gap-3.5 border-b border-ink/10 py-2 text-left active:opacity-60">
                <Wrap look={p.look} size={32} mood={w.score / 5} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] font-bold">{w.place.name}</span>
                  <span className="block truncate text-[14.5px] text-ink/70">{when(w.at)}{w.text ? `: ${w.text}` : ""}</span>
                </span>
                <Score value={w.score} />
              </button>
            </li>
          ))}
        </ul>
        {!wraps.length && p.isYou && <Button className="w-full" onClick={() => open({ kind: "log" })}>Log a wrap</Button>}
      </section>
    </div>
  );
}
