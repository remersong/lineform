import { CardLayout, type CardProps, type Doc } from "@lineform/card";

// What's still on the household's list.
export default function Card({ data, size }: CardProps<{ items: Doc<{ name: string }>[] | null }>) {
  const items = data.items ?? [];
  return (
    <CardLayout
      className="bg-[#f4f7f2] text-[#14321f]"
      padding={size === "wide" ? 20 : 16}
      footer={<p className="truncate text-sm text-[#14321f]/60">{items.length ? "to get" : "All stocked"}</p>}
    >
      <p className="text-5xl leading-none font-extrabold text-[#15803d]">{items.length}</p>
      <ul className="mt-3 space-y-1 text-[15px] font-medium">
        {items.slice(0, size === "wide" ? 3 : 2).map((i) => (
          <li key={i.id} className="truncate">
            {i.name}
          </li>
        ))}
      </ul>
    </CardLayout>
  );
}
