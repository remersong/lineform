// Recordings of the real website and apps (demos/, copied to public/films by scripts/copy-films.mjs), for the landing page and /demo.
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Plays while it's on screen, unless the person paused it or asked for less motion. Loads when it's first about to play. */
export function Film({ name, label, size, start = 0, poster = name, video, onTime, className = "" }: { name: string; label: string; size: [number, number]; /** Seconds in, for the first time through. */ start?: number; poster?: string; video?: RefObject<HTMLVideoElement | null>; onTime?: (seconds: number) => void; className?: string }) {
  const own = useRef<HTMLVideoElement>(null);
  const ref = video ?? own;
  const [wanted, setWanted] = useState(() => !still());
  const [near, setNear] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setNear(e!.isIntersecting), { threshold: 0.3 });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, [ref]);
  useEffect(() => {
    if (near && wanted) ref.current!.play().catch(() => {}); // refused, as in low power mode: the button still says Play
    else ref.current!.pause();
  }, [near, wanted, ref]);
  const toggle = () => {
    if (playing) return setWanted(false);
    setWanted(true);
    ref.current!.play().catch(() => {});
  };
  return (
    <div className={`group/film relative overflow-hidden ${className}`}>
      <video ref={ref} src={`/films/${name}.mp4`} poster={`/films/${poster}.jpg`} width={size[0]} height={size[1]} aria-label={label} muted playsInline loop preload="none" className="block h-auto w-full" onLoadedMetadata={(e) => start && !e.currentTarget.currentTime && (e.currentTarget.currentTime = start)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(e) => onTime?.(e.currentTarget.currentTime)} />
      <PlayButton playing={playing} onClick={toggle} className={`absolute right-[5%] bottom-3 transition-opacity ${playing ? "opacity-0 group-hover/film:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-60" : ""}`} />
    </div>
  );
}

/** Parts of a recording, by the second each starts at: which one is showing, and going to one. */
export function useMoments(starts: number[]) {
  const video = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState(0);
  const show = (i: number) => {
    video.current!.currentTime = starts[i]!;
    setAt(starts[i]!);
    video.current!.play().catch(() => {});
  };
  return { video, showing: starts.filter((s) => at >= s).length - 1, onTime: setAt, show };
}

/** A phone around a recording of one, at whatever width it's given. */
export const phoneFrame = "rounded-[15%/7%] border-[clamp(5px,.55vw,8px)] border-[#17181b] bg-[#17181b]";
export const windowFrame = "rounded-[clamp(8px,1vw,14px)] bg-white shadow-[0_0_0_1px_rgba(0,0,0,.1),0_18px_50px_rgba(0,0,0,.12)]";

export const PlayButton = ({ playing, onClick, className }: { playing: boolean; onClick: () => void; className: string }) => (
  <button onClick={onClick} aria-label={playing ? "Pause" : "Play"} className={`grid size-9 lg:size-11 place-items-center rounded-full bg-[#17181b]/75 text-white hover:bg-[#17181b] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#1d4ed8] ${className}`}>
    {playing ? <Pause className="size-4.5 fill-current" /> : <Play className="ml-0.5 size-4.5 fill-current" />}
  </button>
);
