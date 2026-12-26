import type { Msg } from "@lineform/bridge";

export interface Transport {
  send(msg: Msg): void;
  listen(handler: (msg: Msg) => void): void;
}

type BridgeGlobal = typeof globalThis & {
  webkit?: { messageHandlers?: { lineform?: { postMessage(msg: unknown): void } } };
  __lineformReceive?: (msg: unknown) => void;
};

export const isMsg = (value: unknown): value is Msg =>
  !!value && typeof value === "object" && (value as Msg).v === 1 && typeof (value as Msg).type === "string";

/** iOS: WKScriptMessageHandler + evaluateJavaScript. Web: postMessage to and from the parent shell. */
export function detectTransport(g: BridgeGlobal = globalThis as BridgeGlobal): Transport | null {
  const ios = g.webkit?.messageHandlers?.lineform;
  if (ios) {
    return {
      send: (msg) => ios.postMessage(msg),
      listen: (handler) => {
        g.__lineformReceive = (msg) => isMsg(msg) && handler(msg);
      },
    };
  }
  const win = g as unknown as Window;
  if (typeof window !== "undefined" && win.parent && win.parent !== win) {
    return {
      // The app runs in an opaque origin, so the target origin can't be named; the shell checks event.source.
      send: (msg) => win.parent.postMessage(msg, "*"),
      listen: (handler) =>
        win.addEventListener("message", (e) => {
          if (e.source === win.parent && isMsg(e.data)) handler(e.data);
        }),
    };
  }
  return null;
}
