import { CardLayout, type CardProps, type Doc } from "@lineform/card";

type Poll = { question: string; options: string[]; closed?: boolean; closesAt?: string | null };

// The newest open question, and how many are open. (Vote counts live on the server, so the card doesn't show them.)
export default function Card({ data, size, now }: CardProps<{ polls: Doc<Poll>[] | null }>) {
  const open = (data.polls ?? []).filter((p) => !p.closed && !(p.closesAt && Date.parse(p.closesAt) <= now.getTime()));
  const latest = open[0];
  return (
    <CardLayout
      className="bg-gradient-to-br from-violet-500 to-violet-700 text-white"
      padding={size === "wide" ? 20 : 16}
      footer={<p className="truncate text-sm font-medium opacity-90">{open.length === 1 ? "1 open poll" : `${open.length} open polls`}</p>}
    >
      {latest ? (
        <p className={`font-bold leading-tight ${size === "wide" ? "line-clamp-3 text-[26px]" : "line-clamp-4 text-[19px]"}`}>{latest.question}</p>
      ) : (
        <p className={`font-bold leading-tight ${size === "wide" ? "text-[26px]" : "text-[19px]"}`}>Ask the group something</p>
      )}
    </CardLayout>
  );
}
