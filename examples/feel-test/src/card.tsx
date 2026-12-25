/** @jsxImportSource @euclid/card */
import { Caption, Card, Pill, Progress, Row, Spacer, Title, type CardInput, type Doc } from "@euclid/card";
import { TESTS } from "./tests";

// The library card: how far through the experiments you are, and how they felt.
type Rating = { verdict: "native" | "okay" | "webby" };

export default function card({ data }: CardInput<{ ratings: Doc<Rating>[] | null }>) {
  const ids = new Set(TESTS.map((t) => t.id));
  const ratings = (data.ratings ?? []).filter((r) => ids.has(r.id));
  const count = (v: Rating["verdict"]) => ratings.filter((r) => r.verdict === v).length;
  const left = TESTS.length - ratings.length;
  return (
    <Card>
      <Title>{left === 0 ? "All rated" : ratings.length === 0 ? "Try the experiments" : `${left} left to try`}</Title>
      <Caption tone="muted">{`${ratings.length} of ${TESTS.length} rated`}</Caption>
      <Progress value={ratings.length / TESTS.length} tone="accent" />
      <Spacer />
      {ratings.length > 0 && (
        <Row gap={1}>
          <Pill tone="good">{`${count("native")} native`}</Pill>
          <Pill tone="warn">{`${count("okay")} okay`}</Pill>
          {count("webby") > 0 && <Pill tone="bad">{`${count("webby")} webby`}</Pill>}
        </Row>
      )}
    </Card>
  );
}
