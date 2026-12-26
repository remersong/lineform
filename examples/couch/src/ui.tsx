// Couch's own pieces: posters, rating marks, headers. Dark and poster-led: the artwork does the talking.
import { Ban, Heart, Meh, Search, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ratingLabel, type Rating } from "./data";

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
  return <img src={src} alt="" onError={() => setBroken(true)} className={`shrink-0 rounded-[10px] bg-raise object-cover ${className}`} style={style} />;
}

const RATING_LOOK: Record<Rating, { icon: typeof Heart; color: string }> = {
  loved: { icon: Heart, color: "#fb7185" },
  liked: { icon: ThumbsUp, color: "#4ade80" },
  fine: { icon: Meh, color: "#cbd5e1" },
  disliked: { icon: ThumbsDown, color: "#fb923c" },
  gaveup: { icon: Ban, color: "#a1a1aa" },
};
export const ratingColor = (r: Rating) => RATING_LOOK[r].color;

/** "♥ Loved" in the rating's own color. */
export function RatingMark({ rating, size = 13 }: { rating: Rating; size?: number }) {
  const { icon: Icon, color } = RATING_LOOK[rating];
  return (
    <span className="inline-flex items-center gap-1 font-semibold" style={{ color, fontSize: size }}>
      <Icon size={size} strokeWidth={2.4} fill={rating === "loved" ? color : "none"} />
      {ratingLabel(rating)}
    </span>
  );
}

export function RatingIcon({ rating, size = 18 }: { rating: Rating; size?: number }) {
  const { icon: Icon, color } = RATING_LOOK[rating];
  return <Icon size={size} strokeWidth={2.2} color={color} fill={rating === "loved" ? color : "none"} />;
}

/** A large iOS-style title, with search on the right (clear of the hub's corner button on iPhone). */
export function Header({ title, onSearch, children }: { title: string; onSearch: () => void; children?: ReactNode }) {
  return (
    <div className="shrink-0 px-5 pb-3" style={{ paddingTop: "max(16px, var(--euclid-capsule-height, 0px))" }}>
      <div className="flex items-center gap-3" style={{ paddingRight: "var(--euclid-capsule-width, 0px)" }}>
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
