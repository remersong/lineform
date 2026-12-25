import type { CSSProperties, ReactNode } from "react";

/**
 * A screen that fits the phone: fills the space it's given as a column and never scrolls itself. Put the parts that
 * really are long (a feed, a history) in a <Scroll>; everything else should fit.
 *
 *   <Screen className="p-4">
 *     <h1>Today</h1>
 *     <Scroll><ul>…</ul></Scroll>
 *     <AddButton />
 *   </Screen>
 */
export function Screen(props: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={props.className} style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0, overflow: "hidden", boxSizing: "border-box", ...props.style }}>
      {props.children}
    </div>
  );
}

/** The part of a screen that scrolls: takes the space that's left and scrolls within it, with iOS momentum. */
export function Scroll(props: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={props.className} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", ...props.style }}>
      {props.children}
    </div>
  );
}
