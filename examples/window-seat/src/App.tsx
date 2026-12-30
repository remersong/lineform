import { lineform } from "@lineform/sdk";
import { useLineform } from "@lineform/sdk/react";
import { Sheet } from "@lineform/ui";
import { geoContains } from "d3-geo";
import { format } from "date-fns";
import { useEffect, useMemo, useRef, useState } from "react";
import "./font.css";
import { Earth, Globe, LAND } from "./Globe";
import { AIRPORTS, clocksAt, cloudAt, routeOf, type Route } from "./lookup";
import { flightMs, judge, momentAt, type Side, type Verdict } from "./sun";
import { PlaneWindow, Row } from "./Window";

/** What's kept: the flight, the clock time it leaves (there), and the answer, for the card. */
export type Flight = Route & { departs: string; offset: number; side: Side; kind: Verdict["kind"] };

const inHours = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
};
const soon = () => format(new Date(Date.now() + 86_400_000), "yyyy-MM-dd'T'16:30");

export function App() {
  const { ready, error } = useLineform();
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState("");
  const [departs, setDeparts] = useState(soon);
  const [route, setRoute] = useState<(Route & { offset: number }) | null>(null);
  const [t, setT] = useState(0.5);
  const [cloud, setCloud] = useState<number | null>(null);
  const [status, setStatus] = useState<"idle" | "looking" | "unknown" | "down">("idle");
  const [choosing, setChoosing] = useState(false);
  const asked = useRef(0);

  useEffect(() => {
    if (!ready) return;
    lineform.data
      .query<Flight>("flights", { orderBy: "-updatedAt", limit: 1 })
      .then(({ items: [f] }) => {
        if (!f) return;
        setCode(f.code);
        setDeparts(f.departs);
        setRoute(f);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [ready]);

  const leaves = route ? Date.parse(`${departs}:00Z`) - route.offset * 3_600_000 : NaN;
  const verdict = useMemo(() => (route && !Number.isNaN(leaves) ? judge(route.from, route.to, leaves) : null), [route, leaves]);

  // A new answer: move the plane to the best moment, look at the clouds there, and keep it.
  useEffect(() => {
    if (!route || !verdict) return;
    setT(verdict.best.t);
    setCloud(null);
    let live = true;
    void cloudAt(verdict.best.at, leaves + verdict.best.t * flightMs(route.from, route.to)).then((c) => live && setCloud(c));
    const { code, from, to, offset } = route;
    void lineform.data.set<Flight>("flights", `now_${lineform.user.id}`, { code, from, to, offset, departs, side: verdict.side, kind: verdict.kind }).catch(() => {});
    return () => void (live = false);
  }, [route, verdict, leaves, departs]);

  async function use(find: () => Promise<Route | null>) {
    const ticket = ++asked.current;
    setStatus("looking");
    try {
      const r = await find();
      if (ticket !== asked.current) return;
      if (!r) return setStatus("unknown");
      const [offset = 0] = await clocksAt([r.from, r.to]);
      if (ticket !== asked.current) return;
      setRoute({ ...r, offset });
      setCode(r.code);
      setStatus("idle");
      lineform.haptics.notification("success");
    } catch {
      if (ticket === asked.current) setStatus("down");
    }
  }
  if (error) return <p className="grid h-dvh place-items-center p-8 text-center">Window Seat didn’t start. Close it and open it again.</p>;
  if (!loaded) return null;

  const length = route ? flightMs(route.from, route.to) : 0;
  const moment = route && verdict ? momentAt(route.from, route.to, leaves, t) : null;
  return (
    <div className="flex h-dvh flex-col overflow-hidden" style={{ paddingTop: "max(14px, var(--lineform-safe-top, env(safe-area-inset-top)))" }}>
      <form className="flex shrink-0 gap-3 px-5" style={{ paddingRight: "max(20px, calc(var(--lineform-capsule-width, 0px) + 12px))" }} onSubmit={(e) => (e.preventDefault(), (document.activeElement as HTMLElement | null)?.blur(), code.trim() && void use(() => routeOf(code)))}>
        <label className="w-[100px] shrink-0 border-b-[3px] border-ink pb-1 text-[14px]">
          Flight
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} onBlur={() => code.trim() && code !== route?.code && status !== "looking" && void use(() => routeOf(code))} placeholder="AA100" enterKeyHint="go" autoCapitalize="characters" autoCorrect="off" className="block w-full bg-transparent text-[25px] font-bold leading-tight placeholder:text-ink/30" />
        </label>
        <label className="min-w-0 flex-1 border-b-[3px] border-ink pb-1 text-[14px]">
          Leaves, local time
          <input type="datetime-local" value={departs} onChange={(e) => e.target.value && setDeparts(e.target.value)} className="block h-[32px] w-full bg-transparent text-[16px] font-bold tracking-[-0.045em]" />
        </label>
      </form>
      <div className="flex min-h-[118px] shrink-0 flex-col justify-center px-5 py-3" aria-live="polite">
        <Answer {...{ status, verdict, cloud, length, route }} onChoose={() => setChoosing(true)} />
      </div>
      <div className="relative shrink-0 border-y-[4px] border-ink bg-cabin px-4 pb-3 pt-4">
        <div className="flex justify-between">
          <PlaneWindow side="left" moment={moment} cloud={cloud ?? 0} className="h-[min(25vh,212px)]" />
          <PlaneWindow side="right" moment={moment} cloud={cloud ?? 0} className="h-[min(25vh,212px)]" />
        </div>
        <Row side={verdict && verdict.kind !== "night" ? verdict.side : null} className="mt-1 w-full" />
      </div>
      <div className="relative min-h-0 flex-1">
        {!route && <Earth />}
        {route && moment && (
          <>
            <Globe from={route.from} to={route.to} moment={moment} ms={leaves + t * length} onMove={setT} label={`${inHours(t * length)} after takeoff`} />
            <p className="pointer-events-none absolute left-4 top-3 bg-white pr-2 text-[15px] font-bold tabular-nums">{t < 0.004 ? "Takeoff" : t > 0.996 ? "Landing" : `${inHours(t * length)} in`}</p>
          </>
        )}
      </div>
      <Sheet open={choosing} onClose={() => setChoosing(false)} detents={[0.55]} label="Choose airports">
        <form className="flex flex-col gap-6 px-5 pt-3" onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          const [from, to] = ["from", "to"].map((k) => AIRPORTS.find((a) => a.code === d.get(k))!) as [typeof AIRPORTS[number], typeof AIRPORTS[number]];
          if (from === to) return;
          setChoosing(false);
          void use(() => Promise.resolve({ code: code.trim() || `${from.code} to ${to.code}`, from, to }));
        }}>
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="border-b-[3px] border-ink pb-1 text-[14px]">
              {k === "from" ? "Leaving from" : "Going to"}
              <select name={k} defaultValue={k === "from" ? "JFK" : "LAX"} className="block h-10 w-full bg-transparent text-[20px] font-bold">
                {AIRPORTS.map((a) => <option key={a.code} value={a.code}>{a.city} ({a.code})</option>)}
              </select>
            </label>
          ))}
          <button className="h-14 bg-ink text-[18px] font-bold text-white active:opacity-80">Find my seat</button>
        </form>
      </Sheet>
    </div>
  );
}

function Answer({ status, verdict, cloud, length, route, onChoose }: { status: string; verdict: Verdict | null; cloud: number | null; length: number; route: Route | null; onChoose: () => void }) {
  const big = "text-[33px] font-bold leading-[1.05] tracking-[-0.02em]";
  const small = "mt-2 text-[15px] leading-snug";
  const other = (words: string) => <button onClick={onChoose} className="font-bold underline underline-offset-4">{words}</button>;
  if (status === "looking") return <p className={big}>Finding it</p>;
  if (status === "unknown" || status === "down")
    return (
      <>
        <p className={big}>{status === "unknown" ? "Not in the list" : "No answer"}</p>
        <p className={small}>{status === "unknown" ? "That flight number isn’t listed. " : "The flight lookup isn’t working right now. "}{other("Choose the airports")} instead.</p>
      </>
    );
  if (!verdict || !route)
    return (
      <>
        <p className={big}>Which side gets the sunset?</p>
        <p className={small}>Enter your flight, or {other("choose the airports")}.</p>
      </>
    );
  if (verdict.kind === "night") return (<><p className={big}>Either side</p><p className={small}>There’s no sunset or sunrise to see from {route.from.city} to {route.to.city}.</p></>);
  if (verdict.kind === "day") return (<><p className={big}>Sit on the {verdict.side}</p><p className={small}>No sunset or sunrise on this one. The sun stays on the other side.</p></>);
  const { best, kind } = verdict;
  const under = geoContains(LAND, [best.at.lon, best.at.lat]) ? "land" : "water";
  const clouds = cloud === null ? "" : cloud > 70 ? " It may be behind high cloud." : cloud > 30 ? " Some high cloud." : " Clear skies there.";
  return (
    <>
      <p className={big}>Sit on the {verdict.side}</p>
      <p className={small}>{kind === "sunset" ? "Sunset" : "Sunrise"} {best.t < 0.03 ? "as you take off" : best.t > 0.97 ? "as you land" : `${inHours(best.t * length)} in, over ${under}`}.{clouds}</p>
    </>
  );
}
