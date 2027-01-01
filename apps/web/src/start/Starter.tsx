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

/** Stands in for the database: the few calls the template makes, answered from memory. */
const MEMORY = `<script>(()=>{const at=(m)=>new Date(Date.now()-m*6e4).toISOString(),note=(id,text,m)=>({id,text,ownerId:"you",createdAt:at(m),updatedAt:at(m)});const db={notes:[note("a","Tap me when I'm done",1),note("b","Swipe me away",2)]};let n=0;
const json=(v,s=200)=>new Response(s===204?null:JSON.stringify(v),{status:s,headers:{"content-type":"application/json"}});
const tell=(starter)=>parent.postMessage({starter},"*");
window.WebSocket=class{close(){}send(){}};
window.fetch=async(u,o={})=>{const p=new URL(u).pathname.split("/").slice(2).map(decodeURIComponent),b=o.body?JSON.parse(o.body):{},now=new Date().toISOString();
if(p[0]==="members")return json({members:[{id:"you",name:"You",role:"owner",isYou:true}]});
if(p[0]!=="data")return json({error:{code:"not_here",message:"Not in this copy"}},404);
const list=db[p[1]]??=[];
if(p[2]==="query"){tell("up");if(p[1]==="board")tell({everyone:true});return json({items:[...list].sort((a,c)=>c.createdAt.localeCompare(a.createdAt))})}
if(o.method==="POST"){const d={...b,id:"n"+Date.now()+n++,ownerId:"you",createdAt:now,updatedAt:now};list.push(d);tell({kept:String(b.text??"")});return json(d)}
const i=list.findIndex(d=>d.id===p[2]);if(i<0)return json({error:{code:"not_found",message:"Not found"}},404);
if(o.method==="DELETE"){list.splice(i,1);return json(null,204)}
if(o.method==="PATCH"){Object.assign(list[i],b,{updatedAt:now});return json(list[i])}
return json(list[i])}})()</script>`;

let page: Promise<string> | undefined;
const load = () =>
  (page ??= fetch("/starter/app.txt").then(async (r) => {
    const html = r.ok ? await r.text() : "";
    // The site answers addresses it doesn't know with its own page.
    if (!html.includes(ORIGIN)) throw new Error("The starter app isn't here");
    return html.replaceAll(ORIGIN, location.origin).replace(/<head>/i, (head) => head + MEMORY);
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
