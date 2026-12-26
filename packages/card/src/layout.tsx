import type { CSSProperties, ReactNode } from "react";

/**
 * The usual card shape: your main picture on top, and a footer line in the strip beside the library's icon notch
 * (bottom right), centered on the icon. The layout keeps the notch clear, so you don't have to.
 *
 *   <CardLayout className="bg-emerald-50" footer={<span className="text-xs">2 hours ago</span>}>
 *     <BigNumber />
 *   </CardLayout>
 *
 * Without a footer, the main part fills the card and keeping the corner clear is up to you. For full-bleed pictures
 * (a map, a photo) skip CardLayout and let the notch cut into the picture.
 */
export function CardLayout(props: {
  children: ReactNode;
  /** The line beside the icon: a caption, a time, a row of dots. */
  footer?: ReactNode;
  /** Space around the content, in points. */
  padding?: number;
  /** Background and text classes for the whole card. */
  className?: string;
  style?: CSSProperties;
}) {
  const { children, footer, padding = 16, className, style } = props;
  const icon = "calc(var(--lineform-card-notch, 52px) - 7px)";
  return (
    <div className={className} style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", boxSizing: "border-box", ...style }}>
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding, paddingBottom: footer == null ? padding : 6 }}>{children}</div>
      {footer != null && (
        <div style={{ height: icon, flexShrink: 0, display: "flex", alignItems: "center", minWidth: 0, paddingLeft: padding, paddingRight: "calc(var(--lineform-card-notch, 52px) + 6px)" }}>
          {footer}
        </div>
      )}
    </div>
  );
}
