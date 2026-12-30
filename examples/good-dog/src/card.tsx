import { type CardProps, type Doc } from "@lineform/card";
import { lastOf, moodOf, type Dog, type Entry } from "./mood";
import { Face } from "./Face";
import "./font.css";

type Data = { dogs: Doc<Dog>[] | null; log: Doc<Entry>[] | null; people: { id: string; name: string; isYou: boolean }[] | null };
const WANTS = { hungry: "is hungry", walk: "wants a walk", awake: "is happy", asleep: "is fine" };
const SHORT = { hungry: "Hungry", walk: "Wants a walk", awake: "Happy", asleep: "Fine" };

// The same face, cropped to the eyes and nose.
export default function Card({ data, size, now }: CardProps<Data>) {
  const log = data.log ?? [];
  const at = new Date(now).getTime();
  const mood = moodOf(log, at);
  const fed = lastOf(log, "fed");
  const by = data.people?.find((p) => p.id === fed?.ownerId);
  const wide = size === "wide";
  return (
    <div className="relative size-full overflow-hidden bg-fur text-ink">
      <div className="absolute" style={wide ? { inset: "-150px 0 auto 60px", height: 560 } : { inset: "-92px -20px auto -20px", height: 430 }}><Face mood={mood} look={{ x: 0, y: 0.2 }} patted={false} /></div>
      <div className="absolute inset-x-0 bottom-0 bg-collar px-4 text-white" style={{ height: "calc(var(--lineform-card-notch, 52px) - 7px)", paddingRight: "calc(var(--lineform-card-notch, 52px) + 6px)" }}>
        <p className="flex h-full items-center truncate text-[14px]">{wide ? `${data.dogs?.[0]?.name ?? "Jagger"} ${WANTS[mood]}` : SHORT[mood]}{wide && fed && by && mood !== "hungry" ? `, fed by ${by.isYou ? "you" : by.name.split(" ")[0]}` : ""}</p>
      </div>
    </div>
  );
}
