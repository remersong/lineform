/** @jsxImportSource @euclid/card */
import { Caption, Card, Dots, Pill, Row, Spacer, Title, type CardInput, type Doc } from "@euclid/card";
import { format, parseISO, subDays } from "date-fns";

// The library card: today's dose at a glance, and the last two weeks.
type Data = {
  today: Doc<{ takenAt: string }> | null;
  recent: Doc[] | null;
  settings: Doc<{ name?: string; dose?: string; time?: string }> | null;
};

export default function card({ data, now }: CardInput<Data>) {
  const taken = new Set((data.recent ?? []).map((d) => d.id));
  const day = (d: Date) => format(d, "yyyy-MM-dd");
  const days = Array.from({ length: 14 }, (_, i) => subDays(now, 13 - i));
  let streak = 0;
  for (let d = data.today ? now : subDays(now, 1); taken.has(day(d)); d = subDays(d, 1)) streak++;
  const name = data.settings?.name ?? "Meds";
  const due = data.settings?.time ? format(parseISO(`2000-01-01T${data.settings.time}`), "h:mm a") : null;

  return (
    <Card>
      <Row align="center">
        <Pill tone={data.today ? "good" : "warn"}>{data.today ? "Taken" : "Not yet"}</Pill>
        <Spacer />
        {streak > 1 && <Caption tone="muted">{streak} days in a row</Caption>}
      </Row>
      <Title>{name}</Title>
      <Caption tone="muted">{data.today ? `at ${format(parseISO(data.today.takenAt), "h:mm a")}` : due ? `due at ${due}` : (data.settings?.dose ?? "today")}</Caption>
      <Spacer />
      <Dots values={days.map((d) => (taken.has(day(d)) ? true : day(d) === day(now) ? null : false))} columns={7} tone="accent" />
    </Card>
  );
}
