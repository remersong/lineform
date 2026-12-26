import { CardLayout, type CardProps, type Doc } from "@lineform/card";
import { TESTS } from "./tests";

// The library card: one square per experiment, colored by how it felt, like a contribution graph.
type Rating = { verdict: "native" | "okay" | "webby" };
const COLOR = { native: "bg-emerald-500", okay: "bg-amber-400", webby: "bg-rose-500" };

export default function Card({ data, size }: CardProps<{ ratings: Doc<Rating>[] | null }>) {
  const byId = new Map((data.ratings ?? []).map((r) => [r.id, r.verdict]));
  const rated = TESTS.filter((t) => byId.has(t.id)).length;
  const wide = size === "wide";
  const legend = wide ? (
    <div className="flex gap-3 text-[11px] opacity-85">
      <span>■ <span className="text-emerald-300">native</span></span>
      <span>■ <span className="text-amber-300">okay</span></span>
      <span>■ <span className="text-rose-300">webby</span></span>
    </div>
  ) : (
    <span className="text-[12px] opacity-75">rated</span>
  );
  return (
    <CardLayout className="bg-gradient-to-br from-teal-700 to-teal-900 text-white" padding={wide ? 20 : 16} footer={legend}>
      <div className="flex items-baseline justify-between">
        <span className={`font-bold leading-none ${wide ? "text-4xl" : "text-3xl"}`}>
          {rated}
          <span className="text-base font-semibold opacity-60">/{TESTS.length}</span>
        </span>
        {wide && <span className="text-[12px] opacity-75">experiments rated</span>}
      </div>
      <div className="flex-1" />
      <div className={`grid ${wide ? "grid-cols-10 gap-2" : "grid-cols-5 gap-1.5"}`}>
        {TESTS.map((t) => {
          const v = byId.get(t.id);
          return <span key={t.id} className={`aspect-square rounded-[5px] ${v ? COLOR[v] : "bg-white/12 ring-1 ring-white/20"}`} />;
        })}
      </div>
    </CardLayout>
  );
}
