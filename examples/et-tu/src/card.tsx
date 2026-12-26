import { CardLayout, type CardProps, type Doc } from "@lineform/card";
import "./font.css";
import { DEFAULT_LOOK, lookFor, Wrap, type Look } from "./art";

type Latest = Doc<{ place: { name: string }; score: number; text?: string }>;
type Data = { latest: Latest[] | null; people: { id: string; name: string; isYou: boolean }[] | null; profiles: Doc<Look>[] | null };

// The last wrap anyone had, with the face it earned.
export default function Card({ data, size }: CardProps<Data>) {
  const w = data.latest?.[0];
  const wide = size === "wide";
  const who = w && data.people?.find((p) => p.id === w.ownerId);
  const look = w ? (data.profiles?.find((p) => p.ownerId === w.ownerId) ?? lookFor(w.ownerId)) : DEFAULT_LOOK;
  const fat = { fontFamily: "var(--font-fat)" };
  return (
    <CardLayout className="bg-romaine text-ink" padding={wide ? 18 : 14} footer={<p className="truncate text-[13px] font-semibold">{w ? `${who?.isYou ? "You" : (who?.name.split(" ")[0] ?? "A friend")} at ${w.place.name}` : "Find one that’s open"}</p>}>
      <div className={`flex flex-1 items-center ${wide ? "gap-6" : "gap-2.5"}`}>
        <Wrap size={wide ? 108 : 66} mood={w ? w.score / 5 : 0.8} look={look} />
        <div className="min-w-0 flex-1">
          <p style={fat} className={`leading-none ${wide ? "text-[62px]" : "text-[40px]"}`}>{w ? w.score : "?"}</p>
          {wide && <p style={fat} className="mt-2 line-clamp-2 text-[19px] leading-tight">{w ? w.text || "out of 5" : "Had a wrap lately?"}</p>}
        </div>
      </div>
    </CardLayout>
  );
}
