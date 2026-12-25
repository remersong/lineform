import { parseCard } from "@euclid/contracts";
import { expect, test } from "vitest";
import { Caption, Card, Dots, Row, Spacer, Title } from "../src";

test("JSX builds a valid card tree", () => {
  const taken = true;
  const card = (
    <Card>
      <Row>
        <Title tone={taken ? "good" : "warn"}>{taken ? "Taken" : "Not yet"}</Title>
        <Spacer />
      </Row>
      <Caption>at {9}:14</Caption>
      {false && <Caption>hidden</Caption>}
      <Dots values={[true, false, null]} columns={7} />
    </Card>
  );
  expect(card).toEqual({
    type: "card",
    children: [
      { type: "stack", direction: "row", children: [{ type: "text", text: "Taken", style: "title", tone: "good" }, { type: "spacer" }] },
      { type: "text", text: "at 9:14", style: "caption" },
      { type: "dots", values: [true, false, null], columns: 7 },
    ],
  });
  expect(parseCard(card).ok).toBe(true);
});

test("too-deep cards are refused", () => {
  const deep = <Card><Row><Row><Row><Row><Title>x</Title></Row></Row></Row></Row></Card>;
  expect(parseCard(deep)).toMatchObject({ ok: false });
});

test("the package's node types match the contract", () => {
  type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
  const same: Same<import("../src/types").CardNode, import("@euclid/contracts").CardNode> = true;
  expect(same).toBe(true);
});
