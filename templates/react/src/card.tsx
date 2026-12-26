import { CardLayout, type CardProps, type Doc } from "@lineform/card";

// The card the library shows for this app: a small picture, drawn like the rest of the app (React + Tailwind),
// showing one useful thing at a glance. Nothing in it can be tapped. Its data comes from "card" in lineform.json.
// Sizes: 350×236 ("wide", the app used last) and 167×196 ("small"). The library puts your icon in a notch at the
// bottom right; CardLayout keeps it clear and puts the footer beside it. Preview it in the Card tab next to your app.
// Delete this file (and "card") and the library shows a snapshot of the app instead.
export default function Card({ data, size }: CardProps<{ notes: Doc<{ text: string }>[] | null }>) {
  const items = data.notes ?? [];
  return (
    <CardLayout
      className="bg-gradient-to-br from-sky-400 to-indigo-600 text-white"
      padding={size === "wide" ? 20 : 16}
      footer={<p className="truncate text-sm opacity-90">{items[0]?.text ?? "Nothing yet"}</p>}
    >
      <div className="flex-1" />
      <p className="text-5xl font-bold leading-none">{items.length}</p>
    </CardLayout>
  );
}
