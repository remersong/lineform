/** @jsxImportSource @euclid/card */
import { Caption, Card, Spacer, Text, Title, type CardInput, type Doc } from "@euclid/card";
import { formatDistanceToNowStrict, parseISO } from "date-fns";

// The library card: the latest nudge someone sent you.
type Nudge = { to: string; emoji: string; text: string };

export default function card({ data, me }: CardInput<{ forMe: Doc<Nudge>[] | null }>) {
  const nudges = (data.forMe ?? []).filter((n) => n.ownerId !== me);
  const latest = nudges[0];
  if (!latest) {
    return (
      <Card>
        <Title>No nudges yet</Title>
        <Caption tone="muted">Share Nudge with someone, then poke each other.</Caption>
      </Card>
    );
  }
  return (
    <Card>
      <Caption tone="accent">Someone nudged you</Caption>
      <Title>{`${latest.emoji} ${latest.text}`}</Title>
      <Spacer />
      <Text tone="muted">{formatDistanceToNowStrict(parseISO(latest.createdAt), { addSuffix: true })}</Text>
    </Card>
  );
}
