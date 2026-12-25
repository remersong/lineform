import type { CardNode } from "@euclid/contracts";

export type Child = CardNode | string | number | boolean | null | undefined | Child[];

export function flatten(children: Child): (CardNode | string | number)[] {
  if (children === null || children === undefined || typeof children === "boolean") return [];
  return Array.isArray(children) ? children.flatMap(flatten) : [children];
}
