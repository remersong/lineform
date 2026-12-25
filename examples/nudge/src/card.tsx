import { CardLayout, type CardProps, type Doc } from "@euclid/card";
import { formatDistanceToNowStrict, parseISO } from "date-fns";

// The library card: the newest post in the feed, as a message from the person who sent it.
type Nudge = { to: string; emoji: string; text: string };
type Person = { id: string; name: string; isYou: boolean };
const COLORS = ["#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];
const colorFor = (id: string) => COLORS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length]!;

export default function Card({ data, size }: CardProps<{ latest: Doc<Nudge>[] | null; people: Person[] | null }>) {
  const n = data.latest?.[0];
  const people = new Map((data.people ?? []).map((p) => [p.id, p]));
  const name = (id: string) => (people.get(id)?.isYou ? "You" : (people.get(id)?.name ?? "Someone"));
  const wide = size === "wide";
  if (!n) {
    return (
      <CardLayout className="bg-gradient-to-br from-rose-400 to-rose-600 text-white" footer={<p className="text-[13px] leading-tight opacity-85">Share Nudge, then nudge each other.</p>}>
        <div className="flex-1" />
        <span className="text-4xl">👋</span>
        <p className="mt-2 font-display text-lg font-bold leading-tight">Poke someone</p>
      </CardLayout>
    );
  }
  const forYou = people.get(n.to)?.isYou && !people.get(n.ownerId)?.isYou;
  return (
    <CardLayout
      className={`bg-gradient-to-b ${forYou ? "from-rose-100 to-rose-50" : "from-zinc-100 to-white"}`}
      padding={wide ? 20 : 14}
      footer={<p className="text-[11px] text-zinc-500">{formatDistanceToNowStrict(parseISO(n.createdAt), { addSuffix: true })}</p>}
    >
      <div className="flex items-center gap-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-bold text-white" style={{ background: colorFor(n.ownerId) }}>
          {name(n.ownerId).charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 truncate text-[12px] text-zinc-600">
          <b className="text-zinc-900">{name(n.ownerId)}</b> → <b className={forYou ? "text-rose-600" : "text-zinc-900"}>{name(n.to)}</b>
        </span>
      </div>
      <div className={`mt-3 flex flex-1 flex-col justify-center rounded-[22px] rounded-tl-md bg-white shadow-[0_6px_20px_-10px_rgba(0,0,0,0.35)] ${wide ? "px-5" : "px-3.5"}`}>
        <span className={wide ? "text-6xl" : "text-5xl"}>{n.emoji}</span>
        <span className={`mt-1 font-display font-bold leading-tight text-zinc-900 ${wide ? "text-2xl" : "text-lg"} line-clamp-2`}>{n.text}</span>
      </div>
    </CardLayout>
  );
}
