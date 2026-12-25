/** @jsxImportSource @euclid/card */
import { Caption, Card, List, Spacer, Title, type CardInput, type Doc } from "@euclid/card";

// The library card: the nearest stores from your last search.
type Search = { where: string; at: string; nearest: { name: string; km: number }[] };

const distance = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

export default function card({ data }: CardInput<{ last: Doc<Search> | null }>) {
  const last = data.last;
  if (!last?.nearest?.length) {
    return (
      <Card>
        <Title>Find a bottle shop</Title>
        <Caption tone="muted">Near you, or near any address.</Caption>
      </Card>
    );
  }
  return (
    <Card>
      <Caption tone="accent">{last.where === "you" ? "Nearest to you" : `Near ${last.where}`}</Caption>
      <Title>{last.nearest[0]!.name}</Title>
      <Spacer />
      <List items={last.nearest.map((s) => ({ text: s.name, detail: distance(s.km) }))} />
    </Card>
  );
}
