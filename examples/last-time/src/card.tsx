/** @jsxImportSource @euclid/card */
import { Card, Caption, List, Spacer, Title, type CardInput, type Doc } from "@euclid/card";
import { age, status, type Thing } from "./model";

// The library card: whatever is most overdue first.
export default function card({ data, now }: CardInput<{ things: Doc<Thing>[] | null }>) {
  const things = (data.things ?? []).map((t) => ({ t, s: status(t, now) })).sort((a, b) => b.s.urgency - a.s.urgency);
  const late = things.filter((x) => x.s.state === "late");
  const title = late.length === 0 ? "All caught up" : late.length === 1 ? `${late[0]!.t.name} is overdue` : `${late.length} things overdue`;
  return (
    <Card>
      <Title tone={late.length ? "bad" : "good"}>{title}</Title>
      {things.length === 0 && <Caption tone="muted">Add the things you do now and then.</Caption>}
      <Spacer />
      <List
        items={things.slice(0, 4).map(({ t, s }) => {
          const a = age(s.elapsed);
          return { text: `${t.emoji ?? ""} ${t.name}`.trim(), detail: a.unit ? `${a.count} ${a.unit}` : a.count, tone: s.state === "late" ? "bad" : s.state === "due" ? "warn" : "muted" };
        })}
      />
    </Card>
  );
}
