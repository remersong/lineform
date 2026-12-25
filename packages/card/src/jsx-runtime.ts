// JSX for cards: components are plain functions, so <Title>Hi</Title> is just Title({ children: "Hi" }).
import type { CardNode } from "@euclid/contracts";
import { flatten, type Child } from "./children";

type Component = (props: Record<string, unknown>) => unknown;

export function jsx(type: Component | string, props: Record<string, unknown>) {
  if (typeof type !== "function") throw new Error(`<${type}> isn't available in cards. Use Card, Title, Text, Row, Dots and the rest from "@euclid/card".`);
  return type(props);
}
export const jsxs = jsx;
export const Fragment = (props: { children?: Child }) => flatten(props.children ?? null);

export namespace JSX {
  export type Element = CardNode;
  export type IntrinsicElements = Record<never, never>;
  export type ElementChildrenAttribute = { children: unknown };
}
