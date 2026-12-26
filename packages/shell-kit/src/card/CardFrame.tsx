import { CARD_NOTCH, CARD_SIZES, type CardSize } from "@lineform/contracts";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { cardDocument } from "./document";

/**
 * One card, rendered: the app's card.html in a sandboxed frame (opaque origin, scripts only) at the library's size,
 * with nothing to tap, framed like the hub frames it: rounded, with the notch where the library puts the app's icon
 * (a placeholder here). Reports errors the card hits.
 */
export function CardFrame(props: {
  html: string;
  /** Load card.html from this URL and send the data by message (for pages whose own policy blocks inline script). */
  src?: string;
  data: unknown;
  size: CardSize;
  me: string;
  /** What sits in the notch: the app's icon in the library; a placeholder in the editors. */
  icon?: ReactNode;
  onResult?: (r: { ok: boolean; error?: string }) => void;
}) {
  const { html, src, data, size, me } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const onResult = useRef(props.onResult);
  onResult.current = props.onResult;
  const doc = useMemo(() => (src ? undefined : cardDocument(html, { data, size, me })), [src, html, data, size, me]);
  const send = () => frame.current?.contentWindow?.postMessage({ lineformCardInput: { data, size, me, now: new Date().toISOString() } }, "*");
  useEffect(() => {
    if (src) send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, data, size, me, html]);
  const { width, height } = CARD_SIZES[size];

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = (e.data as { lineformCard?: { ok: boolean; error?: string } })?.lineformCard;
      if (msg) onResult.current?.(msg);
    };
    addEventListener("message", listen);
    return () => removeEventListener("message", listen);
  }, []);

  const radius = size === "wide" ? 28 : 24;
  const notch = CARD_NOTCH[size];
  return (
    <div style={{ position: "relative", width, height }}>
      <div style={{ width, height, clipPath: `path('${notchedCard(width, height, radius, notch)}')`, background: "#fff" }}>
        <iframe
          ref={frame}
          key={src ? html.length : undefined}
          title="Card"
          {...(src ? { src, onLoad: send } : { srcDoc: doc })}
          sandbox="allow-scripts"
          style={{ width, height, border: 0, display: "block", pointerEvents: "none" }}
        />
      </div>
      {props.icon ? (
        <div style={{ position: "absolute", right: 0, bottom: 0 }}>{props.icon}</div>
      ) : (
        <div
          title="Your app's icon goes here"
          style={{ position: "absolute", right: 0, bottom: 0, width: notch - 7, height: notch - 7, borderRadius: (notch - 7) * 0.27, background: "rgba(120,120,130,0.35)" }}
        />
      )}
    </div>
  );
}

/** SVG path of a card with a rounded bite out of its bottom-right corner (NotchedCard in the iOS hub). */
function notchedCard(w: number, h: number, r: number, n: number, q = 11) {
  return [
    `M${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w} ${r} V${h - n - q} A${q} ${q} 0 0 1 ${w - q} ${h - n}`,
    `H${w - n + q} A${q} ${q} 0 0 0 ${w - n} ${h - n + q} V${h - q} A${q} ${q} 0 0 1 ${w - n - q} ${h}`,
    `H${r} A${r} ${r} 0 0 1 0 ${h - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`,
  ].join(" ");
}
