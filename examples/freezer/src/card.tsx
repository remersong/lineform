import { type CardProps, type Doc } from "@lineform/card";
import type { Item } from "./items";
import { Pack } from "./Pack";

// The newest things in, on their shelf.
export default function Card({ data, size, now }: CardProps<{ items: Doc<Item>[] | null }>) {
  const items = data.items ?? [];
  const wide = size === "wide";
  const show = items.slice(0, wide ? 3 : 1);
  return (
    <div className="relative size-full overflow-hidden" style={{ background: "linear-gradient(#fff, #d9edf7 45%, #c3e0ee)", fontFamily: "ui-rounded, system-ui, sans-serif", color: "#0f2a43" }}>
      <div className="absolute inset-x-0 flex items-end justify-center gap-2" style={{ bottom: "calc(var(--lineform-card-notch, 52px) - 2px)" }}>
        {show.map((i) => <Pack key={i.id} item={i} now={new Date(now).getTime()} width={wide ? 96 : 104} />)}
      </div>
      <div className="absolute inset-x-0 h-[7px] bg-white" style={{ bottom: "calc(var(--lineform-card-notch, 52px) - 9px)", boxShadow: "0 5px 8px #0f2a4333" }} />
      <p className="absolute bottom-3 left-4 text-[14px] font-bold">{items.length ? `${items.length === 20 ? "20+" : items.length} thing${items.length === 1 ? "" : "s"} inside` : "Empty"}</p>
    </div>
  );
}
