import { CardLayout, type CardProps, type Doc } from "@lineform/card";
import type { Item } from "./data";

export default function Card({ data }: CardProps<{ low: Doc<Item>[] | null }>) {
  const low = data.low ?? [];
  return (
    <CardLayout className={low.length ? "bg-low text-lowink" : "bg-green text-white"} footer={<span className="text-sm font-semibold">{low.length ? "Running low" : "Restock"}</span>}>
      {low.length ? (
        <ul className="flex-1 space-y-0.5 overflow-hidden text-lg leading-tight font-bold">{low.map((i) => <li key={i.id} className="truncate">{i.name}</li>)}</ul>
      ) : (
        <p className="grid flex-1 place-items-center text-2xl font-extrabold">All stocked</p>
      )}
    </CardLayout>
  );
}
