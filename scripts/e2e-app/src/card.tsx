import type { CardProps } from "@lineform/card";

export default function Card({ data }: CardProps) {
  const [first] = data.items ?? [];
  return <div className="flex h-full items-center justify-center">{first ? String(first.text) : "Nothing yet"}</div>;
}
