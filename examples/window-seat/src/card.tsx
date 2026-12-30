import { type CardProps, type Doc } from "@lineform/card";
import "./font.css";
import { judge, type Airport, type Side } from "./sun";
import { PlaneWindow } from "./Window";

type Flight = { code: string; from: Airport; to: Airport; departs: string; offset: number; side: Side; kind: string };

// Your window, at the moment to look out of it.
export default function Card({ data, size }: CardProps<{ flights: Doc<Flight>[] | null }>) {
  const f = data.flights?.[0];
  const wide = size === "wide";
  const v = f && judge(f.from, f.to, Date.parse(`${f.departs}:00Z`) - f.offset * 3_600_000);
  return (
    <div className={`relative flex size-full gap-4 bg-cabin text-ink ${wide ? "px-5 py-4" : "flex-col items-center pt-3"}`}>
      <PlaneWindow side={v?.side ?? "right"} moment={v ? v.best : null} className={wide ? "h-full" : "h-[116px]"} />
      <div className={wide ? "pt-3" : "absolute bottom-3 left-3.5 pr-[52px]"}>
        <p className={`font-bold leading-[1.05] ${wide ? "text-[29px]" : "text-[17px]"}`}>{v ? (v.kind === "night" ? "Either side" : `Sit on the ${v.side}`) : "Which side?"}</p>
        {f && <p className={wide ? "mt-2 text-[15px]" : "mt-0.5 text-[12px]"}>{f.from.code} to {f.to.code}</p>}
      </div>
    </div>
  );
}
