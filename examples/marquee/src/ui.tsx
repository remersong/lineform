// Marquee's own pieces: posters, rating marks, headers. Dark and poster-led: the artwork does the talking.
import { lineform } from "@lineform/sdk";
import { Ban, Heart, Meh, Search, Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ratingOf, RATINGS, type Entry, type Rating } from "./data";

/** A poster at 2:3, or the title on a soft gradient when there isn't one (or it fails to load). */
export function Poster({ src, title, width, className = "" }: { src: string | null; title: string; width: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const style = { width, height: Math.round(width * 1.5) };
  if (!src || broken) {
    const hue = [...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
    return (
      <div
        className={`grid shrink-0 place-items-center overflow-hidden rounded-[10px] p-2 text-center font-semibold leading-tight text-white/85 ${className}`}
        style={{ ...style, background: `linear-gradient(160deg, hsl(${hue} 35% 30%), hsl(${(hue + 40) % 360} 40% 16%))`, fontSize: Math.max(10, width / 7) }}
      >
        {title}
      </div>
    );
  }
  return <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className={`shrink-0 rounded-[10px] bg-raise object-cover ${className}`} style={style} />;
}

const RATING_LOOK: Record<Rating, { icon: typeof Heart; color: string }> = {
  loved: { icon: Heart, color: "#fb7185" },
  liked: { icon: ThumbsUp, color: "#4ade80" },
  fine: { icon: Meh, color: "#cbd5e1" },
  disliked: { icon: ThumbsDown, color: "#fb923c" },
  gaveup: { icon: Ban, color: "#a1a1aa" },
};
export const ratingColor = (r: Rating) => RATING_LOOK[r].color;

export function RatingIcon({ rating, size = 18 }: { rating: Rating; size?: number }) {
  const { icon: Icon, color } = RATING_LOOK[rating];
  return <Icon size={size} strokeWidth={2.4} color={color} fill={rating === "loved" ? color : "none"} />;
}

/** A heart and a 9, in the rating's own color (or the word, for titles that never got a number). */
export function RatingMark({ e, size = 13 }: { e: Entry; size?: number }) {
  const rating = ratingOf(e);
  if (!rating) return null;
  return (
    <span aria-label={`You: ${RATINGS[rating]}${e.score ? `, ${e.score} out of 10` : ""}`} className="inline-flex items-center gap-1 font-bold tabular-nums" style={{ color: ratingColor(rating), fontSize: size }}>
      <RatingIcon rating={rating} size={size} />
      {e.score && rating !== "gaveup" ? e.score : RATINGS[rating]}
    </span>
  );
}

export function Imdb({ rating, size = 14 }: { rating?: string | null; size?: number }) {
  if (!rating) return null;
  return (
    <span aria-label={`IMDb ${rating}`} className="inline-flex items-center gap-1 font-semibold tabular-nums text-white/75" style={{ fontSize: size }}>
      <Star size={size - 2} fill="currentColor" strokeWidth={0} className="-translate-y-px" /> {rating}
    </span>
  );
}

/** A choice you can turn on and off. */
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      aria-pressed={on}
      onClick={() => (lineform.haptics.selection(), onClick())}
      className={`h-10 max-w-full shrink-0 truncate rounded-full px-4 text-[15px] font-semibold active:scale-[0.97] ${on ? "bg-gold text-black" : "bg-raise text-ink"}`}
    >
      {children}
    </button>
  );
}

/** A large iOS-style title, with search on the right (clear of the hub's corner button on iPhone). */
export function Header({ title, onSearch, children }: { title: string; onSearch: () => void; children?: ReactNode }) {
  return (
    <div className="shrink-0 px-5 pb-3" style={{ paddingTop: "max(16px, var(--lineform-capsule-height, 0px))" }}>
      <div className="flex items-center gap-3" style={{ paddingRight: "var(--lineform-capsule-width, 0px)" }}>
        <h1 className="flex-1 text-[32px] font-bold tracking-tight">{title}</h1>
        <button aria-label="Find a show or movie" onClick={onSearch} className="grid size-10 place-items-center rounded-full bg-card text-ink active:bg-raise">
          <Search size={19} strokeWidth={2.4} />
        </button>
      </div>
      {children}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="px-8 pt-20 text-center">
      <p className="text-[20px] font-bold">{title}</p>
      <p className="mt-1.5 text-muted">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function GoldButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className="h-[52px] w-full rounded-2xl bg-gold text-[17px] font-bold text-black active:opacity-85 disabled:opacity-40">
      {children}
    </button>
  );
}

/** How far through a show you are, as a ring (Sequel's pie, but quieter). */
export function Ring({ value, size = 44, stroke = 4, children }: { value: number; size?: number; stroke?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--color-gold)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(1, Math.max(0, value)))}
          style={{ transition: "stroke-dashoffset 600ms ease" }}
        />
      </svg>
      {children && <span className="absolute text-[11px] font-bold">{children}</span>}
    </span>
  );
}

/** A thin progress bar, for rows and posters. */
export function Bar({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span className={`block h-[3px] overflow-hidden rounded-full bg-white/12 ${className}`}>
      <span className="block h-full rounded-full bg-gold transition-[width] duration-500" style={{ width: `${Math.round(Math.min(1, value) * 100)}%` }} />
    </span>
  );
}

/** The round check you tap to mark an episode watched. One tap, no confirmation. */
export function Check({ on, onClick, label, size = 34 }: { on: boolean; onClick: () => void; label: string; size?: number }) {
  return (
    <button
      aria-label={label}
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      key={String(on)}
      className={`grid shrink-0 place-items-center rounded-full transition active:scale-90 ${on ? "bg-gold text-black" : "text-white/55 ring-2 ring-inset ring-white/25"}`}
      style={{ width: size, height: size, animation: on ? "check-pop 340ms cubic-bezier(0.3, 1.5, 0.5, 1)" : undefined }}
    >
      <svg width={size * 0.46} height={size * 0.46} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: on ? 1 : 0.55 }}>
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </button>
  );
}
