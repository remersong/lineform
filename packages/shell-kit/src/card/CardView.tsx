import type { Card, CardNode, CardTone } from "@euclid/contracts";
import type { CSSProperties } from "react";

// A card drawn the way the hub's library draws it (apps/ios/Sources/Cards.swift), for the web and desktop.
// Inline styles: this file is used by apps whose Tailwind doesn't scan it.

export const CARD_SIZES = { wide: { width: 350, height: 236 }, small: { width: 167, height: 196 } } as const;

const TONES: Record<CardTone, string> = { default: "currentColor", accent: "", good: "#16a34a", warn: "#d97706", bad: "#dc2626", muted: "rgba(127,127,135,1)" };

export function CardView({ card, accent, size, dark = false }: { card: Card; accent: string; size: "wide" | "small"; dark?: boolean }) {
  const wide = size === "wide";
  const { width, height } = CARD_SIZES[size];
  return (
    <div
      style={{
        width,
        height,
        boxSizing: "border-box",
        borderRadius: wide ? 28 : 24,
        overflow: "hidden",
        background: `linear-gradient(180deg, ${accent}22 0%, transparent 50%), ${dark ? "#212126" : "#fff"}`,
        color: dark ? "#f2f2f5" : "#17171c",
        boxShadow: "0 0 0 1px rgba(0,0,0,0.05), 0 10px 24px -12px rgba(0,0,0,0.35)",
        padding: wide ? 20 : 16,
        display: "flex",
        flexDirection: "column",
        gap: wide ? 8 : 6,
        fontFamily: "-apple-system, BlinkMacSystemFont, system-ui, sans-serif",
      }}
    >
      {card.children.map((n, i) => (
        <Node key={i} node={n} accent={accent} wide={wide} />
      ))}
    </div>
  );
}

function Node({ node, accent, wide }: { node: CardNode; accent: string; wide: boolean }) {
  const color = (tone?: CardTone, fallback: CardTone = "default") => {
    const t = tone ?? fallback;
    return t === "accent" ? accent : TONES[t];
  };
  switch (node.type) {
    case "text": {
      const styles: Record<string, CSSProperties> = {
        title: { fontSize: wide ? 24 : 19, fontWeight: 700, fontFamily: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif", lineHeight: 1.15 },
        value: { fontSize: wide ? 40 : 32, fontWeight: 800, fontFamily: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif", lineHeight: 1 },
        body: { fontSize: wide ? 16 : 14 },
        caption: { fontSize: wide ? 14 : 12, fontWeight: 500 },
      };
      const lines = node.style === "body" ? 3 : 2;
      return (
        <div style={{ ...styles[node.style], color: color(node.tone), display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{node.text}</div>
      );
    }
    case "stack":
      return (
        <div
          style={{
            display: "flex",
            flexDirection: node.direction,
            gap: [0, 4, 8, 14][node.gap ?? 1],
            alignItems: node.align === "start" ? "flex-start" : node.align === "end" ? "flex-end" : node.direction === "row" ? "center" : "flex-start",
          }}
        >
          {node.children.map((n, i) => (
            <Node key={i} node={n} accent={accent} wide={wide} />
          ))}
        </div>
      );
    case "spacer":
      return <div style={{ flex: 1 }} />;
    case "pill": {
      const c = color(node.tone, "accent");
      return (
        <span style={{ alignSelf: "flex-start", fontSize: 13, fontWeight: 600, color: c, background: `color-mix(in srgb, ${c} 14%, transparent)`, padding: "4px 10px", borderRadius: 999, whiteSpace: "nowrap" }}>
          {node.text}
        </span>
      );
    }
    case "dots": {
      const c = color(node.tone, "accent");
      const cols = Math.max(1, Math.min(14, node.columns ?? 7));
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, ${wide ? 16 : 12}px))`, justifyContent: "space-between", gap: 5 }}>
          {node.values.map((v, i) => (
            <span key={i} style={{ aspectRatio: "1", borderRadius: "50%", background: v === true ? c : v === false ? "rgba(127,127,135,0.18)" : "transparent", boxShadow: v === null ? `inset 0 0 0 1.5px ${c}99` : undefined }} />
          ))}
        </div>
      );
    }
    case "progress": {
      const c = color(node.tone, "accent");
      return (
        <div style={{ height: 6, borderRadius: 3, background: "rgba(127,127,135,0.18)" }}>
          <div style={{ height: 6, borderRadius: 3, background: c, width: `${Math.max(3, node.value * 100)}%` }} />
        </div>
      );
    }
    case "list": {
      const items = node.items.slice(0, wide ? 5 : 3);
      return (
        <div>
          {items.map((item, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", padding: `${wide ? 6 : 4}px 0`, borderTop: i ? "1px solid rgba(127,127,135,0.2)" : undefined }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: wide ? 15 : 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.text}</span>
              {item.detail && <span style={{ fontSize: wide ? 13 : 12, fontWeight: 600, color: color(item.tone, "muted"), whiteSpace: "nowrap" }}>{item.detail}</span>}
            </div>
          ))}
        </div>
      );
    }
  }
}
