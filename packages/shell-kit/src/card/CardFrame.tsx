import { CARD_SIZES, type CardSize } from "@euclid/contracts";
import { useEffect, useMemo, useRef } from "react";
import { cardDocument } from "./document";

/**
 * One card, rendered: the app's card.html in a sandboxed frame (opaque origin, scripts only) at the library's size,
 * with nothing to tap, framed like the hub frames it. Reports errors the card hits.
 */
export function CardFrame(props: {
  html: string;
  /** Load card.html from this URL and send the data by message (for pages whose own policy blocks inline script). */
  src?: string;
  data: unknown;
  size: CardSize;
  me: string;
  onResult?: (r: { ok: boolean; error?: string }) => void;
}) {
  const { html, src, data, size, me } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const onResult = useRef(props.onResult);
  onResult.current = props.onResult;
  const doc = useMemo(() => (src ? undefined : cardDocument(html, { data, size, me })), [src, html, data, size, me]);
  const send = () => frame.current?.contentWindow?.postMessage({ euclidCardInput: { data, size, me, now: new Date().toISOString() } }, "*");
  useEffect(() => {
    if (src) send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, data, size, me, html]);
  const { width, height } = CARD_SIZES[size];

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = (e.data as { euclidCard?: { ok: boolean; error?: string } })?.euclidCard;
      if (msg) onResult.current?.(msg);
    };
    addEventListener("message", listen);
    return () => removeEventListener("message", listen);
  }, []);

  return (
    <div style={{ width, height, borderRadius: size === "wide" ? 28 : 24, overflow: "hidden", background: "#fff", boxShadow: "0 0 0 1px rgba(0,0,0,0.05), 0 10px 24px -12px rgba(0,0,0,0.35)" }}>
      <iframe
        ref={frame}
        key={src ? html.length : undefined}
        title="Card"
        {...(src ? { src, onLoad: send } : { srcDoc: doc })}
        sandbox="allow-scripts"
        style={{ width, height, border: 0, display: "block", pointerEvents: "none" }}
      />
    </div>
  );
}
