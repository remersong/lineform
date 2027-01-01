// The app everyone starts from, running on /start. It's the real template, built with the site (scripts/make-starter.mjs). Nobody has an account
// yet, so what it saves is kept in the page, and the page is told when that happens.
import { hostBridge } from "@lineform/shell-kit";
import { useEffect, useRef, useState } from "react";
import { still } from "../pages/film";

const ORIGIN = "https://starter.invalid"; // what the script writes where the site's address goes
/** How wide the phone is to the app. It's drawn smaller than that. */
const WIDTH = 330;

export type Use = { kept: string } | { everyone: true };
type Word = { starter?: "up" | Use };

let page: Promise<string> | undefined;
const load = () =>
  (page ??= fetch("/starter/app.txt").then(async (r) => {
    const html = r.ok ? await r.text() : "";
    // The site answers addresses it doesn't know with its own page.
    if (!html.includes(ORIGIN)) throw new Error("The starter app isn't here");
    return html.replaceAll(ORIGIN, location.origin);
  }));

/** Fills the box it's in. Shows a picture of itself until it's running, or if it can't. */
export function Starter({ onUse }: { onUse: (u: Use) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [up, setUp] = useState(false);
  const latest = useRef(onUse);
  latest.current = onUse;

  useEffect(() => {
    const el = box.current!;
    const sized = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    sized.observe(el);
    let gone = false;
    load().then((h) => !gone && setHtml(h), () => {});
    return () => ((gone = true), sized.disconnect());
  }, []);

  useEffect(() => {
    if (!html || !iframe.current) return;
    const frame = iframe.current;
    const hear = (e: MessageEvent<Word>) => {
      if (e.source !== frame.contentWindow || !e.data?.starter) return;
      if (e.data.starter === "up") setUp(true);
      else latest.current(e.data.starter);
    };
    addEventListener("message", hear);
    const stop = hostBridge({
      iframe: frame,
      apiUrl: location.origin,
      token: { token: "here", expiresAt: new Date(Date.now() + 864e5).toISOString() },
      refreshToken: async () => ({ token: "here", expiresAt: new Date(Date.now() + 864e5).toISOString() }),
      user: { id: "you", displayName: "You", picture: null },
      app: { id: "template", name: "My App", role: "owner", env: "preview", deploymentNumber: 0 },
      device: [],
    });
    return () => (removeEventListener("message", hear), stop());
  }, [html]);

  const scale = size ? size[0] / WIDTH : 1;
  return (
    <div ref={box} className="relative h-full overflow-hidden bg-white [color-scheme:light]">
      <img src="/start/starter.png" alt={up ? "" : "The starter app: a list of notes with a box to add one"} className="absolute inset-x-0 top-0 w-full" />
      {html && size && (
        <iframe
          ref={iframe}
          title="The starter app, running"
          srcDoc={html}
          sandbox="allow-scripts allow-forms"
          style={{ width: WIDTH, height: size[1] / scale, transform: `scale(${scale})` }}
          className={`absolute top-0 left-0 origin-top-left border-0 bg-white pt-9 ${still() ? "" : "transition-opacity duration-300"} ${up ? "" : "opacity-0"}`}
        />
      )}
    </div>
  );
}
