import { CardLayout, type CardProps, type Doc } from "@lineform/card";

type Entry = { title: string; poster: string | null; lastWatched?: string | null };

// What's on the go: the shows you're watching, as a fan of posters. Images come from OMDb's poster host (connects).
export default function Card({ data, size }: CardProps<{ watching: Doc<Entry>[] | null }>) {
  const shows = data.watching ?? [];
  const wide = size === "wide";
  const posters = shows.filter((s) => s.poster).slice(0, wide ? 4 : 2);
  return (
    <CardLayout
      className="bg-gradient-to-br from-[#2a2112] via-[#17171d] to-[#0f0f13] text-white"
      padding={wide ? 18 : 14}
      footer={
        <p className="truncate text-sm font-medium text-white/80">
          {shows.length ? (shows.length === 1 ? `Watching ${shows[0]!.title}` : shows.length > 3 ? `${shows[0]!.title} and more` : `${shows.length} on the go`) : "Nothing on the go"}
        </p>
      }
    >
      {posters.length ? (
        <div className="flex flex-1 items-center">
          {posters.map((s, i) => (
            <img
              key={s.id}
              src={s.poster!}
              alt=""
              className="rounded-lg object-cover shadow-[0_10px_24px_-8px_rgba(0,0,0,0.9)] ring-1 ring-white/10"
              style={{ width: wide ? 84 : 66, height: wide ? 126 : 99, marginLeft: i ? (wide ? -18 : -22) : 0, transform: `rotate(${(i - (posters.length - 1) / 2) * 4}deg)`, zIndex: 10 - i }}
            />
          ))}
        </div>
      ) : (
        <p className={`flex-1 font-bold leading-tight ${wide ? "text-[24px]" : "text-[18px]"}`}>What are you watching?</p>
      )}
    </CardLayout>
  );
}
