// Small pieces the screens share.
import { lineform } from "@lineform/sdk";
import { format, formatDistanceToNowStrict, isToday, isYesterday } from "date-fns";
import type { ReactNode } from "react";
import { Wrap, type Look } from "./art";
import type { Person } from "./data";
import { moodOf } from "./data";

export function Button({ children, onClick, kind = "solid", disabled, className = "" }: { children: ReactNode; onClick: () => void; kind?: "solid" | "soft" | "plain"; disabled?: boolean; className?: string }) {
  const look = { solid: "bg-ink text-white active:bg-leaf", soft: "bg-ink/9 text-ink active:bg-ink/18", plain: "text-ink active:opacity-60" }[kind];
  return (
    <button onClick={onClick} disabled={disabled} className={`flex h-12 items-center justify-center gap-2 rounded-[15px] px-4 text-[16px] font-bold transition-transform active:scale-[0.97] disabled:opacity-35 ${look} ${className}`}>
      {children}
    </button>
  );
}

export function Chip({ on, onClick, children, tone = "ink" }: { on: boolean; onClick: () => void; children: ReactNode; tone?: "ink" | "tomato" }) {
  return (
    <button
      aria-pressed={on}
      onClick={() => {
        lineform.haptics.selection();
        onClick();
      }}
      className={`h-10 whitespace-nowrap rounded-full px-3.5 text-[14.5px] font-semibold transition-transform active:scale-95 ${on ? (tone === "tomato" ? "bg-tomato text-white" : "bg-leaf text-white") : "bg-ink/8 text-ink"}`}
    >
      {children}
    </button>
  );
}

export function Face({ person, size = 40, score, onClick }: { person: Person; size?: number; score?: number; onClick?: () => void }) {
  const wrap = <Wrap look={person.look} size={size} mood={score == null ? 0.75 : moodOf(score)} />;
  return onClick ? <button aria-label={`${person.isYou ? "Your" : `${person.name}'s`} wraps`} onClick={onClick} className="active:scale-95">{wrap}</button> : wrap;
}

/** Five croutons' worth, shown as a number people can compare at a glance. */
export function Score({ value, size = 22 }: { value: number; size?: number }) {
  return <span className="font-fat tabular-nums leading-none" style={{ fontSize: size }} aria-label={`${value} out of 5`}>{Number.isInteger(value) ? value : value.toFixed(1)}</span>;
}

export const first = (p: Person) => (p.isYou ? "You" : p.name.split(" ")[0]!);
export function when(iso: string) {
  const d = new Date(iso);
  if (isToday(d)) return Date.now() - d.getTime() < 60_000 ? "just now" : `${formatDistanceToNowStrict(d)} ago`;
  return isYesterday(d) ? "yesterday" : format(d, d.getFullYear() === new Date().getFullYear() ? "EEE, MMM d" : "MMM d, yyyy");
}
export const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, 2).join(", ")} and ${list.length - 2} more`);
export function minutes(n: number) {
  return n < 60 ? `${n} min` : format(new Date(Date.now() + n * 60_000), "h:mm a").replace(":00", "").toLowerCase();
}

/** A website, menu or map, outside the app. Hubs that can't open links yet get the share sheet, which can. */
export function openLink(url: string) {
  lineform.haptics.impact("light");
  void (lineform.ui.open ? lineform.ui.open(url) : lineform.ui.share({ url })).catch(() => {});
}

/** Something to do when there's nothing to show. */
export function Nothing({ look, mood = 0.5, title, text, children }: { look?: Look; mood?: number; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-8 pt-10 text-center">
      <Wrap mood={mood} look={look} size={104} blinks />
      <p className="mt-5 font-fat text-[25px] leading-tight">{title}</p>
      <p className="mt-2 max-w-[290px] text-[16px] leading-snug text-ink/75">{text}</p>
      {children && <div className="mt-5 flex w-full max-w-[300px] flex-col gap-2">{children}</div>}
    </div>
  );
}

/** Leaves the hub's corner button clear. */
export const TOP = "max(18px, calc(env(safe-area-inset-top) + 6px))";
