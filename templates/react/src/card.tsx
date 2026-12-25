/** @jsxImportSource @euclid/card */
import { Caption, Card, List, Spacer, Title, type CardInput, type Doc } from "@euclid/card";

// The card the library shows for this app: what matters at a glance. Its data comes from "card" in euclid.json.
// Preview it with the Card tab next to your app preview. Delete this file (and "card") to show a snapshot instead.
export default function card({ data }: CardInput<{ items: Doc<{ text: string }>[] | null }>) {
  const items = data.items ?? [];
  if (items.length === 0) {
    return (
      <Card>
        <Title>Nothing yet</Title>
        <Caption tone="muted">Add your first item.</Caption>
      </Card>
    );
  }
  return (
    <Card>
      <Title>{items.length === 1 ? "1 item" : `${items.length}+ items`}</Title>
      <Spacer />
      <List items={items.slice(0, 3).map((i) => ({ text: i.text }))} />
    </Card>
  );
}
