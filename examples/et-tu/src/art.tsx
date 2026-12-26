// The wrap. It's everyone's avatar, the rating control and the voice of the feed, drawn from two numbers: how good the
// wrap was (0 to 1) and how it's dressed.
import { useId, type CSSProperties } from "react";

export const TORTILLAS = {
  flour: { name: "Flour", base: "#f6dcae", shade: "#e2b877", spot: "#c58a45" },
  spinach: { name: "Spinach", base: "#b5cf7f", shade: "#8fb157", spot: "#5f8438" },
  tomato: { name: "Sun-dried tomato", base: "#f0a27e", shade: "#d97e57", spot: "#a94f2e" },
  wheat: { name: "Whole wheat", base: "#d9ab74", shade: "#b98549", spot: "#855525" },
} as const;
export type Tortilla = keyof typeof TORTILLAS;
export const TOPPERS = { none: "Nothing", olive: "Olive", shades: "Shades", bow: "Bow", lemon: "Lemon" } as const;
export type Topper = keyof typeof TOPPERS;
export type Look = { tortilla: Tortilla; topper: Topper };
export const DEFAULT_LOOK: Look = { tortilla: "flour", topper: "none" };

/** People who haven't dressed their wrap yet still get their own. */
export function lookFor(id: string): Look {
  const n = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const t = Object.keys(TORTILLAS) as Tortilla[];
  return { tortilla: t[n % t.length]!, topper: "none" };
}

const INK = "#17351f";
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** `mood`: 0 betrayed, 1 hail Caesar. */
export function Wrap({ mood = 0.62, look = DEFAULT_LOOK, size = 64, crown, className, style, blinks }: { mood?: number; look?: Look; size?: number; crown?: boolean; className?: string; style?: CSSProperties; blinks?: boolean }) {
  const id = useId();
  const c = TORTILLAS[look.tortilla] ?? TORTILLAS.flour;
  const m = Math.max(0, Math.min(1, mood));
  const betrayed = m <= 0.12;
  const thrilled = crown ?? m >= 0.97;
  const grin = m > 0.72;
  // The better it was, the more it's stuffed.
  const lift = mix(9, -5, m);
  const smile = mix(-8, 9, m);
  const lid = m < 0.4 ? mix(5, 0, m / 0.4) : 0;
  const line = { stroke: INK, strokeWidth: 3.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg width={size} height={(size * 152) / 120} viewBox="0 0 120 152" className={className} style={{ overflow: "visible", flexShrink: 0, ...style }} aria-hidden>
      <defs>
        <clipPath id={id}>
          <path d="M27 49 C25 78 29 109 36 137 C47 147 73 147 84 137 C91 109 95 78 93 49 C78 59 42 59 27 49 Z" />
        </clipPath>
      </defs>
      <g transform={`rotate(${mix(-7, 4, m)} 60 140)`}>
        {/* What's in it */}
        <g transform={`translate(0 ${lift})`}>
          <path d="M29 56 C20 47 22 37 30 38 C27 27 38 21 45 28 C48 16 63 15 67 25 C74 16 88 21 86 32 C97 31 100 44 91 55 Z" fill="#7fb93f" {...line} />
          <path d="M42 34 C45 40 45 46 43 52 M66 30 C66 38 67 44 65 52 M83 37 C80 42 79 47 79 52" fill="none" stroke="#c9e58c" strokeWidth="3" strokeLinecap="round" />
          <rect x="47" y="28" width="17" height="22" rx="7" transform="rotate(-14 55 39)" fill="#eebd74" {...line} />
          <path d="M50 36 l10 -3 M52 42 l10 -3" stroke="#a8672c" strokeWidth="2.6" strokeLinecap="round" />
          <rect x="70" y="33" width="14" height="14" rx="3.5" transform="rotate(18 77 40)" fill="#d99a4e" {...line} />
          <path d="M34 45 l7 -5 M62 26 l6 -4" stroke="#fff6d4" strokeWidth="4" strokeLinecap="round" />
        </g>
        {/* Tortilla */}
        <path d="M27 49 C25 78 29 109 36 137 C47 147 73 147 84 137 C91 109 95 78 93 49 C78 59 42 59 27 49 Z" fill={c.base} {...line} />
        <g clipPath={`url(#${id})`}>
          <path d="M79 40 C84 78 82 112 72 150 L100 150 L100 40 Z" fill={c.shade} opacity="0.75" />
          <g fill={c.spot} opacity="0.4">
            <ellipse cx="37" cy="68" rx="4" ry="2.6" />
            <ellipse cx="84" cy="74" rx="3.2" ry="4.4" />
            <ellipse cx="62" cy="63" rx="3" ry="2" />
            <ellipse cx="36" cy="101" rx="2.6" ry="3.6" />
          </g>
          {/* Foil, torn along the top */}
          <path d="M20 112 L31 107 L39 114 L49 108 L58 115 L68 108 L77 114 L87 107 L100 113 L100 150 L20 150 Z" fill="#cfdaea" {...line} />
          <path d="M40 124 l7 9 M61 122 l-5 12 M77 122 l-4 10" stroke="#8fa3c4" strokeWidth="2.6" strokeLinecap="round" fill="none" />
        </g>
        <path d="M27 49 C25 78 29 109 36 137 C47 147 73 147 84 137 C91 109 95 78 93 49" fill="none" {...line} />
        {/* Face */}
        {(m > 0.55 || betrayed) && (
          <g fill={betrayed ? "#8fb1e8" : "#ee7d62"} opacity={betrayed ? 1 : 0.55}>
            {betrayed ? <path d="M43 88 c-4 6 -4 9 0 9 c4 0 4 -3 0 -9 Z" /> : <><ellipse cx="40" cy="91" rx="5" ry="3.4" /><ellipse cx="78" cy="91" rx="5" ry="3.4" /></>}
          </g>
        )}
        {m >= 0.86 ? (
          <path d="M43 83 C45 77 51 77 53 83 M66 83 C68 77 74 77 76 83" fill="none" {...line} strokeWidth="4" />
        ) : (
          <g style={blinks ? { animation: "blink 5s infinite", transformOrigin: "60px 81px" } : undefined}>
            <circle cx="48" cy="81" r={betrayed ? 5 : 4} fill={INK} />
            <circle cx="71" cy="81" r={betrayed ? 5 : 4} fill={INK} />
            <circle cx="49.4" cy="79.4" r="1.4" fill="#fff" />
            <circle cx="72.4" cy="79.4" r="1.4" fill="#fff" />
            {lid > 0.6 && !betrayed && <path d={`M42 ${76 + lid / 2} L54 ${77 + lid / 3} M65 ${77 + lid / 3} L77 ${76 + lid / 2}`} fill="none" {...line} strokeWidth="3.8" />}
            {betrayed && <path d="M42 74 L53 70 M66 70 L77 74" fill="none" {...line} />}
          </g>
        )}
        {grin ? (
          <path d={`M50 90 C52 ${mix(99, 104, (m - 0.72) / 0.28)} 67 ${mix(99, 104, (m - 0.72) / 0.28)} 69 90 Z`} fill="#8e2a1c" {...line} />
        ) : betrayed ? (
          <ellipse cx="59.5" cy="96" rx="4.5" ry="5.5" fill="#8e2a1c" {...line} />
        ) : (
          <path d={`M51 ${93 - smile / 3} Q59.5 ${93 + smile} 68 ${93 - smile / 3}`} fill="none" {...line} />
        )}
        {look.topper === "shades" && (
          <g>
            <path d="M34 77 L84 77" {...line} />
            <path d="M39 76 h17 v5 c0 9 -17 9 -17 0 Z M63 76 h17 v5 c0 9 -17 9 -17 0 Z" fill={INK} {...line} />
            <path d="M43 79 l4 5 M67 79 l4 5" stroke="#8fb1e8" strokeWidth="2.4" strokeLinecap="round" />
          </g>
        )}
        {look.topper === "bow" && <path d="M60 60 L46 53 L46 68 Z M60 60 L74 53 L74 68 Z M57 57 h6 v7 h-6 Z" fill="#2b50be" {...line} />}
        <g transform={`translate(0 ${lift})`}>
          {look.topper === "olive" && !thrilled && (
            <g>
              <path d="M88 0 L76 34" {...line} />
              <ellipse cx="84" cy="11" rx="9" ry="8" fill="#8a9a2f" {...line} />
              <circle cx="87" cy="9" r="2.6" fill="#b93218" />
            </g>
          )}
          {look.topper === "lemon" && !thrilled && (
            <g transform="rotate(16 88 26)">
              <path d="M74 27 a15 15 0 0 1 30 0 Z" fill="#ffe07a" {...line} />
              <path d="M89 26 V16 M89 26 L81 19 M89 26 L97 19" stroke="#fff6d4" strokeWidth="2.6" strokeLinecap="round" />
            </g>
          )}
        </g>
        {thrilled && <Laurel y={lift} />}
        {/* Et tu? */}
        {betrayed && (
          <g transform="rotate(24 96 62)">
            <path d="M96 78 V30" stroke="#6b7f9e" strokeWidth="5" strokeLinecap="round" />
            <path d="M88 12 V24 C88 31 104 31 104 24 V12 M96 12 V28" fill="none" stroke="#6b7f9e" strokeWidth="4" strokeLinecap="round" />
          </g>
        )}
      </g>
    </svg>
  );
}

/** Caesar's crown, for a perfect wrap and the best spot in town. */
function Laurel({ y = 0 }: { y?: number }) {
  const leaf = (x: number, yy: number, r: number) => <ellipse key={`${x}${yy}`} cx={x} cy={yy} rx="8.5" ry="4.4" transform={`rotate(${r} ${x} ${yy})`} fill="#ffd23d" stroke={INK} strokeWidth="2.8" />;
  return <g transform={`translate(0 ${y + 4})`}>{[leaf(27, 38, -70), leaf(28, 24, -48), leaf(38, 13, -24), leaf(93, 38, 70), leaf(92, 24, 48), leaf(82, 13, 24)]}</g>;
}

export function LaurelMark({ size = 20, on = true }: { size?: number; on?: boolean }) {
  const leaves = [[4.6, 14.5, -75], [4.8, 9, -55], [8, 4.6, -30], [19.4, 14.5, 75], [19.2, 9, 55], [16, 4.6, 30]] as const;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ rotate: "180deg" }} aria-hidden>
      {leaves.map(([x, y, r]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="3.7" ry="2" transform={`rotate(${r} ${x} ${y})`} fill={on ? "#2f6b34" : "none"} stroke="currentColor" strokeWidth="1.6" />)}
      <path d="M8 20.5 C10 21.8 14 21.8 16 20.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Crouton({ size = 22, soft }: { size?: number; soft?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <rect x="4" y="4" width="16" height="16" rx="4.5" transform="rotate(-9 12 12)" fill={soft ? "#f3e2b8" : "#dc9f55"} stroke={INK} strokeWidth="2.4" strokeDasharray={soft ? "3 3.4" : undefined} strokeLinecap="round" />
      {!soft && <path d="M9 10 h.01 M14 9 h.01 M12 14 h.01 M15.5 14.5 h.01" stroke="#a8672c" strokeWidth="2.6" strokeLinecap="round" />}
    </svg>
  );
}

/** Croutons thrown in the air. Once, when a wrap is logged. */
export function Croutons() {
  return (
    <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
      {Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        return (
          <span key={i} className="absolute" style={{ ["--x" as string]: `${Math.cos(a) * (90 + (i % 3) * 34)}px`, ["--y" as string]: `${Math.sin(a) * (80 + (i % 4) * 24) - 30}px`, ["--r" as string]: `${(i % 2 ? 1 : -1) * 220}deg`, animation: "toss 900ms cubic-bezier(0.15, 0.7, 0.4, 1) forwards", opacity: 0 }}>
            <Crouton size={16 + (i % 3) * 5} />
          </span>
        );
      })}
    </span>
  );
}
