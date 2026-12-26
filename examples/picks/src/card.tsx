import { CardLayout, type CardProps, type Doc } from "@lineform/card";

const EMOJI: Record<string, string> = { watch: "🎬", read: "📖", eat: "🍜", listen: "🎧" };

// The newest picks from you and your circle.
export default function Card({ data, size }: CardProps<{ picks: Doc<{ kind: string; title: string }>[] | null }>) {
  const picks = data.picks ?? [];
  return (
    <CardLayout className="bg-[#fbf6f1] text-[#3b1d0e]" padding={size === "wide" ? 20 : 16} footer={<p className="truncate text-sm text-[#3b1d0e]/55">{picks.length ? "from your circle" : "No picks yet"}</p>}>
      <ul className="space-y-1.5">
        {picks.slice(0, size === "wide" ? 3 : 2).map((p) => (
          <li key={p.id} className="flex items-center gap-2 text-[15px] font-bold">
            <span>{EMOJI[p.kind] ?? "✨"}</span>
            <span className="truncate">{p.title}</span>
          </li>
        ))}
      </ul>
    </CardLayout>
  );
}
