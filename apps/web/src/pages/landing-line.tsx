// The one line that runs down the landing page (Landing.tsx) and ends as the logo. On wide screens, sections mark where it
// goes with <Point>, in page order, and what branches off it with <Wire>; this measures them and draws everything in one
// SVG, so the line follows the layout at any width. Phones get a straight line down the side (PhoneLine), which the browser
// moves by itself: redrawing an SVG as tall as the page on every scroll is too slow there. Either way it fills with color as
// far as you've scrolled, without rendering React again.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export const LINE = 16;
const BEND = 34;
const TRACK = "#ecedef";
/** Whether the color has reached the end of the line, where the logo takes over. */
const AtEnd = createContext(false);

/** Somewhere the line passes. It gets here down then across, or across then down with `across`. */
export const Point = ({ className, across = false }: { className: string; across?: boolean }) => <span aria-hidden data-point={across ? "across" : "down"} className={`pointer-events-none absolute size-0 ${className}`} />;
/** A straight branch: drawn along the middle of this box, the long way. */
export const Wire = ({ className }: { className: string }) => (
  <span aria-hidden data-wire className={`group/wire pointer-events-none ${className}`}>
    {/* On phones it draws itself. */}
    <span className="absolute inset-0 overflow-hidden rounded-r-full bg-[#ecedef] lg:hidden">
      <span className="absolute inset-0 origin-left scale-x-0 rounded-r-full bg-(--at) transition-transform duration-500 ease-out group-data-on/wire:scale-x-100 motion-reduce:transition-none" />
    </span>
  </span>
);

const COLORS = ["#fdc20c", "#f3863c", "#e93e3a", "#f3863c", "#ffe02e"];
/** How far down the window the color reaches. */
const FRONT = 0.74;
/** The line's color part of the way along, for the branches on phones. */
function colorAt(t: number) {
  const x = Math.min(Math.max(t, 0), 0.9999) * (COLORS.length - 1);
  const part = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  const [a, b, f] = [COLORS[Math.floor(x)]!, COLORS[Math.floor(x) + 1]!, x % 1];
  return `rgb(${[0, 1, 2].map((i) => Math.round(part(a, i) + (part(b, i) - part(a, i)) * f)).join(" ")})`;
}

/** The line on phones. It's all colored, under a gray cover that sticks to one height in the window. */
export const PhoneLine = ({ className }: { className: string }) => (
  <div aria-hidden data-phone-line className={`pointer-events-none absolute w-2.5 overflow-clip rounded-t-full lg:hidden ${className}`}>
    <div className="absolute inset-0" style={{ background: `linear-gradient(${COLORS.join(",")})` }} />
    {/* Taller than the line, so the cover can slide off its end. */}
    <div className="absolute inset-x-0 top-0 -bottom-[2000px]">
      <div className="sticky h-[2000px]" style={{ top: `${FRONT * 100}%`, background: `radial-gradient(circle at 50% 0, transparent 4.5px, ${TRACK} 5px)` }} />
    </div>
  </div>
);

type XY = [number, number];
type Drawing = { w: number; h: number; path: string; lengthAt: XY[]; total: number; wires: { d: string; y: number }[] };

/** Right-angled route through the points, with rounded corners. */
function route(points: { at: XY; across: boolean }[]) {
  const all: XY[] = [];
  for (const { at, across } of points) {
    const last = all.at(-1);
    if (last && Math.abs(last[0] - at[0]) > 1 && Math.abs(last[1] - at[1]) > 1) all.push(across ? [at[0], last[1]] : [last[0], at[1]]);
    all.push(at);
  }
  // Points along a straight run would each get a corner, so keep only where it turns.
  const turns = all.filter((p, i) => i === 0 || i === all.length - 1 || !((all[i - 1]![0] === p[0] && p[0] === all[i + 1]![0]) || (all[i - 1]![1] === p[1] && p[1] === all[i + 1]![1])));
  let d = `M${turns[0]!.join(" ")}`;
  turns.slice(1).forEach((p, i) => {
    const next = turns[i + 2];
    if (!next) return void (d += `L${p.join(" ")}`);
    const from = turns[i]!;
    const r = Math.min(BEND, Math.hypot(p[0] - from[0], p[1] - from[1]) / 2, Math.hypot(next[0] - p[0], next[1] - p[1]) / 2);
    const toward = (q: XY): XY => [p[0] + Math.sign(q[0] - p[0]) * r, p[1] + Math.sign(q[1] - p[1]) * r];
    d += `L${toward(from).join(" ")}Q${p.join(" ")} ${toward(next).join(" ")}`;
  });
  return d;
}

export function LinePage({ header, children, className }: { header: ReactNode; children: ReactNode; className: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const wires = useRef<SVGGElement>(null);
  const [drawing, setDrawing] = useState<Drawing | null>(null); // wide screens only
  const [ended, setEnded] = useState(false);

  useEffect(() => {
    const el = page.current!;
    const measure = () => {
      const o = el.getBoundingClientRect();
      const phone = el.querySelector("[data-phone-line]")!.getBoundingClientRect();
      if (phone.height) {
        for (const w of el.querySelectorAll<HTMLElement>("[data-wire]")) w.style.setProperty("--at", colorAt((w.getBoundingClientRect().top - phone.top) / phone.height));
        return setDrawing(null);
      }
      const seen = (e: Element) => (e as HTMLElement).offsetParent !== null;
      const points = [...el.querySelectorAll<HTMLElement>("[data-point]")].filter(seen).map((e) => {
        const b = e.getBoundingClientRect();
        return { at: [Math.round(b.left - o.left), Math.round(b.top - o.top)] as XY, across: e.dataset.point === "across" };
      });
      const path = route(points);
      const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
      probe.setAttribute("d", path);
      const total = probe.getTotalLength();
      const lengthAt: XY[] = [];
      for (let l = 0; l <= total; l += 24) lengthAt.push([probe.getPointAtLength(l).y, l]);
      const wires = [...el.querySelectorAll<HTMLElement>("[data-wire]")].filter(seen).map((e) => {
        const b = e.getBoundingClientRect();
        const [x, y, w, h] = [b.left - o.left, b.top - o.top, b.width, b.height];
        return { d: w > h ? `M${x} ${y + h / 2}h${w}` : `M${x + w / 2} ${y}v${h}`, y };
      });
      setDrawing({ w: el.offsetWidth, h: el.offsetHeight, path, lengthAt, total, wires });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    document.fonts.ready.then(measure);
    return () => ro.disconnect();
  }, []);

  // Color the line as far as the page has been scrolled.
  useEffect(() => {
    const el = scroller.current!;
    const end = el.querySelector("[data-end]")!;
    let waiting = 0;
    const paint = () => {
      waiting = 0;
      const bottom = el.scrollTop + el.clientHeight > el.scrollHeight - 40;
      const front = el.scrollTop + el.clientHeight * FRONT;
      const top = page.current!.offsetTop; // the header's height
      setEnded(bottom || end.getBoundingClientRect().top < el.clientHeight * FRONT);
      el.toggleAttribute("data-scrolled", el.scrollTop > 8);
      if (!drawing || !line.current) return;
      const reached = bottom ? drawing.total : (drawing.lengthAt.find(([y]) => y + top > front)?.[1] ?? drawing.total);
      line.current.style.strokeDashoffset = `${drawing.total - reached + (reached ? 0 : 20)}`;
      [...wires.current!.children].forEach((w, i) => ((w as SVGPathElement).style.strokeDashoffset = bottom || drawing.wires[i]!.y + top < front ? "0" : "1.05"));
    };
    const onScroll = () => void (waiting ||= requestAnimationFrame(paint));
    paint();
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(waiting);
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [drawing]);

  // The branches on phones, each as the color gets to it.
  useEffect(() => {
    const seen = new IntersectionObserver((all) => all.forEach((e) => e.target.toggleAttribute("data-on", e.isIntersecting || e.boundingClientRect.top < 0)), { root: scroller.current, rootMargin: `0px 0px -${(1 - FRONT) * 100}% 0px` });
    page.current!.querySelectorAll("[data-wire]").forEach((w) => seen.observe(w));
    return () => seen.disconnect();
  }, []);

  const moving = "transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none";
  return (
    <div ref={scroller} className={`group/page ${className}`}>
      {header}
      {/* clip, not hidden: hidden would stop anything inside from sticking. */}
      <div ref={page} className="relative overflow-clip">
        {drawing && (
          <svg aria-hidden width={drawing.w} height={drawing.h} className="pointer-events-none absolute inset-0" fill="none" strokeWidth={LINE} strokeLinecap="round">
            <defs>
              <linearGradient id="line-color" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={drawing.h}>
                {COLORS.map((c, i) => <stop key={i} offset={i / 4} stopColor={c} />)}
              </linearGradient>
            </defs>
            <g stroke={TRACK}>
              {drawing.wires.map((w, i) => <path key={i} d={w.d} />)}
              <path d={drawing.path} />
            </g>
            {/* Drawn empty. paint() then says how far, as a style, which wins over these when the page is measured again. */}
            <g stroke="url(#line-color)">
              <g ref={wires}>{drawing.wires.map((w, i) => <path key={i} d={w.d} pathLength={1} strokeDasharray="1 2" strokeDashoffset={1.05} className={moving} />)}</g>
              <path ref={line} d={drawing.path} strokeDasharray={`${drawing.total} ${drawing.total + 40}`} strokeDashoffset={drawing.total + 20} className={moving} />
            </g>
          </svg>
        )}
        <AtEnd value={ended}>{children}</AtEnd>
      </div>
    </div>
  );
}

// The logo (public/logo.svg) as the last stretch of the line, which comes down into its top left corner at (10, 10). Each
// stroke fills in turn: the top shape from that corner, the two rings, then the bottom shape.
const TURN = "rotate(180 146 143.5)";
const HALF = "M10 -3V10H190A90 90 0 0 1 10 10H40"; // comes down into the corner like the line, and ends past it so it closes
const RING = "M102 108a90 90 0 1 0 180 0a90 90 0 1 0 -180 0Z";
/** The logo's size when its stroke (26 of 298 units) is as thick as the line: 10px on phones, LINE on wide screens. */
export const MARK = "w-[114.6px] lg:w-[183.4px]";

export function EndMark({ label }: { label: string }) {
  const filled = useContext(AtEnd);
  const strokes = (color: boolean) => {
    const stroke = (i: number, gradient: string) =>
      color
        ? {
            stroke: `url(#end-${gradient})`,
            pathLength: 1,
            strokeDasharray: "1 2",
            strokeDashoffset: filled ? 0 : 1.01,
            className: "transition-[stroke-dashoffset] duration-700 ease-in-out motion-reduce:!transition-none",
            style: { transitionDelay: `${filled ? 350 + i * 450 : (2 - i) * 120}ms` },
          }
        : { stroke: TRACK };
    return (
      <g fill="none" strokeWidth={26}>
        <g mask="url(#end-halves)">
          <g mask="url(#end-top)"><path d={RING} {...stroke(1, "c")} /></g>
          <g mask="url(#end-bottom)"><path d={RING} transform={TURN} {...stroke(1, "c")} /></g>
        </g>
        <path d={HALF} {...stroke(0, "a")} />
        <path d={HALF} transform={TURN} {...stroke(2, "a")} />
      </g>
    );
  };
  const everything = <rect x="-20" y="-20" width="332" height="327" fill="#fff" />;
  const area = { maskUnits: "userSpaceOnUse" as const, x: -20, y: -20, width: 332, height: 327 };
  const cut = { fill: "none", stroke: "#000", strokeWidth: 40 };
  return (
    <svg role="img" aria-label={label} viewBox="-3 -3 298 293" className="relative block w-full">
      <defs>
        {([["a", 20, 0, 170, 110], ["c", 120, 60, 270, 190]] as const).map(([id, x1, y1, x2, y2]) => (
          <linearGradient key={id} id={`end-${id}`} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
            <stop offset="0" stopColor="#ffe02e" /><stop offset=".3" stopColor="#fdc20c" /><stop offset=".68" stopColor="#f3863c" /><stop offset="1" stopColor="#e93e3a" />
          </linearGradient>
        ))}
        <clipPath id="end-upper"><rect x="-20" y="-20" width="332" height="163.5" /></clipPath>
        <clipPath id="end-lower"><rect x="-20" y="143.5" width="332" height="163.5" /></clipPath>
        <mask id="end-halves" {...area}>{everything}<path d={HALF} {...cut} fill="#000" /><path d={HALF} {...cut} fill="#000" transform={TURN} /></mask>
        <mask id="end-top" {...area}>{everything}<g clipPath="url(#end-upper)"><path d={RING} {...cut} transform={TURN} /></g></mask>
        <mask id="end-bottom" {...area}>{everything}<g clipPath="url(#end-lower)"><path d={RING} {...cut} /></g></mask>
      </defs>
      {strokes(false)}
      {strokes(true)}
    </svg>
  );
}
