// Logging a wrap: where, then drag the wrap until its face matches yours. Everything after that is optional.
import { lineform } from "@lineform/sdk";
import { useToast } from "@lineform/ui";
import { format } from "date-fns";
import { ChevronRight, MapPin, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNav } from "../App";
import { Croutons, Wrap } from "../art";
import { moodOf, NOTES, roman, SCORES, useEtTu, verdict, type LoggedWrap, type WrapDoc } from "../data";
import { howFar, samePlace, suggestShops, type PlaceRef } from "../places";
import { Button, Chip, first, Score } from "../ui";
import { refOf } from "./Place";

export function Log({ place: given, editing }: { place?: PlaceRef; editing?: LoggedWrap }) {
  const store = useEtTu();
  const { close } = useNav();
  const toast = useToast();
  const [place, setPlace] = useState<PlaceRef | null>(editing?.place ?? given ?? null);
  const [picking, setPicking] = useState(!place);
  const [score, setScore] = useState<number | null>(editing?.score ?? null);
  const [notes, setNotes] = useState<string[]>(editing?.notes ?? []);
  const [text, setText] = useState(editing?.text ?? "");
  const [price, setPrice] = useState(editing?.price != null ? String(editing.price) : "");
  const [day, setDay] = useState(format(editing ? new Date(editing.at) : new Date(), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<LoggedWrap | null>(null);

  if (done) return <Logged wrap={done} />;
  if (picking || !place) {
    return (
      <PickPlace
        onPick={(p) => {
          setPlace(p);
          setPicking(false);
        }}
      />
    );
  }

  const today = format(new Date(), "yyyy-MM-dd");
  const save = async () => {
    if (score == null) return;
    setSaving(true);
    const same = editing && format(new Date(editing.at), "yyyy-MM-dd") === day;
    // Today means now; another day means lunchtime then.
    const at = same ? editing.at : day === today ? new Date().toISOString() : new Date(`${day}T12:30:00`).toISOString();
    const cost = Number.parseFloat(price.replace(",", "."));
    const wrap: WrapDoc = { place, score, notes, text: text.trim(), price: Number.isFinite(cost) && cost > 0 ? cost : null, at };
    try {
      const saved = await store.log(wrap, editing?.id);
      if (editing) {
        close();
        toast("Changes saved");
      } else {
        lineform.haptics.notification("success");
        setDone(saved);
      }
    } catch {
      setSaving(false);
      lineform.haptics.notification("error");
      toast("That didn’t save. Check your connection and try again.");
    }
  };
  const flip = (n: string) => setNotes(notes.includes(n) ? notes.filter((x) => x !== n) : [...notes, n]);

  return (
    <div className="flex min-h-full flex-col">
      <button onClick={() => setPicking(true)} className="ml-5 mr-[calc(20px+var(--lineform-capsule-width,0px))] flex items-center gap-2 py-1.5 text-left active:opacity-60">
        <MapPin size={19} strokeWidth={2.6} className="shrink-0" />
        <span className="truncate text-[17px] font-bold">{place.name}</span>
        <ChevronRight size={18} strokeWidth={2.8} className="shrink-0 text-ink/50" />
      </button>
      <RateWrap score={score} onChange={setScore} />

      <div className="flex-1 space-y-5 px-5 pt-5">
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]" onPointerDown={(e) => e.stopPropagation()}>
          {/* Lead with the notes that fit the score. */}
          {(score != null && score < 3 ? [...NOTES.bad, ...NOTES.good] : [...NOTES.good, ...NOTES.bad]).map((n) => (
            <Chip key={n} on={notes.includes(n)} tone={NOTES.bad.includes(n) ? "tomato" : "ink"} onClick={() => flip(n)}>{n}</Chip>
          ))}
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={400} rows={2} aria-label="What should your friends know?" placeholder="What should your friends know?" className="block w-full resize-none rounded-[16px] bg-ink/7 px-4 py-3 text-[17px] leading-snug outline-none placeholder:text-ink/60" />
        <div className="flex gap-3">
          <label className="flex h-12 flex-1 items-center gap-1.5 rounded-[15px] bg-ink/7 px-4 text-[16px] font-semibold">
            $
            <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.,]/g, "").slice(0, 7))} aria-label="Price" placeholder="Price" className="w-full min-w-0 bg-transparent outline-none placeholder:font-medium placeholder:text-ink/60" />
          </label>
          <label className="relative flex h-12 flex-1 items-center rounded-[15px] bg-ink/7 px-4 text-[16px] font-semibold">
            {day === today ? "Today" : format(new Date(`${day}T12:00:00`), "EEE, MMM d")}
            <input type="date" value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Date" className="absolute inset-0 size-full opacity-0" />
          </label>
        </div>
      </div>
      <div className="sticky bottom-0 bg-gradient-to-t from-[#fffdf6] from-75% to-transparent px-5 pb-4 pt-6">
        <Button className="w-full" disabled={score == null || saving} onClick={() => void save()}>{score == null ? "Rate it first" : editing ? "Save changes" : "Log it"}</Button>
      </div>
    </div>
  );
}

/** Slide anywhere across it. The wrap reacts, half a point at a time. */
function RateWrap({ score, onChange }: { score: number | null; onChange: (n: number) => void }) {
  const { person, me } = useEtTu();
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(score);
  const set = (n: number) => {
    const next = Math.min(5, Math.max(0.5, n));
    if (next === last.current) return;
    last.current = next;
    if (next === 5) lineform.haptics.impact("heavy");
    else lineform.haptics.selection();
    onChange(next);
  };
  const at = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    set(Math.round(((x - r.left - 28) / (r.width - 56)) * 9 + 1) / 2);
  };
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label="How was it?"
      aria-valuemin={0.5}
      aria-valuemax={5}
      aria-valuenow={score ?? undefined}
      aria-valuetext={score == null ? "Not rated" : `${score} out of 5, ${verdict(score)}`}
      onKeyDown={(e) => {
        const step = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 }[e.key];
        if (step) {
          e.preventDefault();
          set((score ?? 2.5) + step);
        }
      }}
      onPointerDown={(e) => {
        e.stopPropagation(); // not a drag of the sheet
        e.currentTarget.setPointerCapture(e.pointerId);
        at(e.clientX);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && at(e.clientX)}
      className="relative mt-1.5 cursor-grab touch-none select-none bg-parm pb-5 pt-6 outline-none"
    >
      <div className="flex flex-col items-center">
        <Wrap look={person(me).look} size={126} mood={score == null ? 0.5 : moodOf(score)} blinks />
        <p className="mt-3 font-fat text-[28px] leading-none">{score == null ? "How was it?" : verdict(score)}</p>
        <p className="mt-1.5 h-6 text-[16px] font-semibold text-ink/75">{score == null ? "Slide to rate" : <><Score value={score} size={19} /> out of 5</>}</p>
      </div>
      <div className="mt-3 flex items-end justify-between px-7" aria-hidden>
        {SCORES.map((s) => (
          <span key={s} className="grid h-7 w-0 place-items-center">
            <span className={`rounded-full transition-all duration-150 ${score != null && s <= score ? "bg-leaf" : "bg-ink/20"}`} style={{ width: s === score ? 24 : Number.isInteger(s) ? 11 : 7, height: s === score ? 24 : Number.isInteger(s) ? 11 : 7 }} />
          </span>
        ))}
      </div>
    </div>
  );
}

function PickPlace({ onPick }: { onPick: (p: PlaceRef) => void }) {
  const store = useEtTu();
  const { finder } = useNav();
  const [text, setText] = useState("");
  const [hits, setHits] = useState<PlaceRef[]>([]);
  const q = text.trim();
  const near = finder.found?.at;
  // Places you've been, then what's around you.
  const usual = useMemo(() => {
    const out: (PlaceRef & { detail: string })[] = [];
    const add = (p: PlaceRef, detail: string) => !out.some((o) => samePlace(o, p)) && out.push({ ...refOf(p), detail });
    for (const w of store.wraps.filter((w) => w.ownerId === store.me).slice(0, 4)) add(w.place, "You’ve had one here");
    for (const w of store.wraps.slice(0, 200)) add(w.place, `${first(store.person(w.ownerId))} had one here`);
    for (const p of [...(finder.found?.open ?? []), ...(finder.found?.unknown ?? [])].sort((a, b) => a.meters - b.meters).slice(0, 25)) add(p, howFar(p.meters));
    return out;
  }, [store, finder.found]);
  useEffect(() => {
    setHits([]);
    if (q.length < 3) return;
    let live = true;
    const t = setTimeout(() => suggestShops(q, near).then((h) => live && setHits(h), () => {}), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, near]);
  const matches = q ? usual.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : usual;
  const list = [...matches, ...hits.filter((h) => !matches.some((m) => samePlace(m, h))).map((h) => ({ ...h, detail: h.address ?? "" }))].slice(0, 30);
  return (
    <div className="px-5 pb-10 pt-2">
      <h2 className="font-fat text-[30px] leading-tight">Where’d you get it?</h2>
      <div className="mt-4 flex h-[52px] items-center gap-3 rounded-[16px] bg-ink/8 px-4">
        <Search size={20} strokeWidth={2.6} className="shrink-0" />
        <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCorrect="off" aria-label="Name of the place" placeholder="Name of the place" className="h-full min-w-0 flex-1 bg-transparent text-[17px] font-semibold outline-none placeholder:font-medium placeholder:text-ink/60" />
      </div>
      <ul className="mt-2">
        {q && !list.some((p) => p.name.toLowerCase() === q.toLowerCase()) && (
          <li>
            <button onClick={() => onPick({ id: `own-${q.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name: q })} className="flex min-h-14 w-full items-center gap-3.5 text-left text-[17px] font-bold text-leaf active:opacity-60">
              <MapPin size={21} strokeWidth={2.6} className="shrink-0" /> <span className="truncate">Use “{q}”</span>
            </button>
          </li>
        )}
        {list.map((p) => (
          <li key={p.id}>
            <button
              onClick={() => {
                lineform.haptics.selection();
                onPick(refOf(p));
              }}
              className="flex min-h-[58px] w-full flex-col justify-center border-b border-ink/10 py-2 text-left active:opacity-60"
            >
              <span className="w-full truncate text-[17px] font-semibold">{p.name}</span>
              {p.detail && <span className="w-full truncate text-[14.5px] text-ink/70">{p.detail}</span>}
            </button>
          </li>
        ))}
      </ul>
      {!q && !list.length && <p className="mt-4 text-[16px] text-ink/75">Type the name of the deli, restaurant or gas station. No judgment.</p>}
    </div>
  );
}

/** The payoff, and at most one question: was it better than your last close call? */
function Logged({ wrap }: { wrap: LoggedWrap }) {
  const store = useEtTu();
  const { close } = useNav();
  const [answered, setAnswered] = useState<string | null>(null);
  const mine = store.wraps.filter((w) => w.ownerId === store.me);
  const count = Math.max(1, mine.length);
  // Everything here is the same dish, so a straight comparison is fair. Only ask when the scores don't settle it.
  const [rival] = useState(() => mine.find((w) => w.id !== wrap.id && w.id !== "new" && !samePlace(w.place, wrap.place) && Math.abs(w.score - wrap.score) <= 0.5));
  const pick = (won: boolean) => {
    lineform.haptics.impact("medium");
    setAnswered(won ? wrap.place.name : rival!.place.name);
    void store.duel(wrap.id, won ? { beat: rival!.place.id } : { lostTo: rival!.place.id }).catch(() => {});
  };
  return (
    <div className="flex min-h-full flex-col px-5 pb-6">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <span className="relative">
          <Croutons />
          <Wrap look={store.person(store.me).look} size={150} mood={moodOf(wrap.score)} style={{ animation: "land 620ms cubic-bezier(0.3, 0.7, 0.3, 1)", transformOrigin: "50% 100%" }} />
        </span>
        <h2 className="mt-7 font-fat text-[40px] leading-none">Wrap {roman(count)}</h2>
        <p className="mt-2.5 text-[17px] text-ink/80">{wrap.place.name} gets {wrap.score} out of 5.</p>
      </div>
      {rival && (
        <div className="mb-5 rounded-[22px] bg-parm p-5">
          <p className="font-fat text-[21px] leading-tight">{answered ? `${answered} it is` : "Which would you eat again?"}</p>
          {!answered && (
            <div className="mt-3.5 grid grid-cols-2 gap-2">
              {[{ n: wrap.place.name, won: true }, { n: rival.place.name, won: false }].map((o) => (
                <button key={String(o.won)} onClick={() => pick(o.won)} className="min-h-14 rounded-[15px] bg-[#fffdf6] px-3 py-2 text-[16px] font-bold leading-tight active:scale-[0.97]">{o.n}</button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2">
        <Button kind="soft" className="flex-1" onClick={() => void lineform.ui.share({ text: `${verdict(wrap.score)} ${wrap.score}/5 for the chicken Caesar wrap at ${wrap.place.name}.${wrap.text ? ` “${wrap.text}”` : ""}` })}>Share</Button>
        <Button className="flex-1" onClick={close}>Done</Button>
      </div>
    </div>
  );
}
