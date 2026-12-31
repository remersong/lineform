// Tries to get data out of an app's page, with and without the guard (src/guard.ts), in real browsers, against servers on this computer only.
//   node packages/contracts/scripts/try-guard.mjs [chrome,webkit,firefox,iphone]   (iphone: Safari in the booted Simulator)
// PROTECTED must show no "CHILD RAN", no "LEAK http" and no "LEAK webrtc". A bare "LEAK connection" is Chrome looking up a site before it
// refuses to go there (docs/security.md).
import { execFileSync } from "node:child_process"; import http from "node:http"; import dgram from "node:dgram"; import { GUARD, withGuard } from "../src/guard.ts"; import { createRequire } from "node:module";
const pw=createRequire(new URL("../../../apps/web/x.js", import.meta.url))("playwright");
const csp=`default-src 'none'; script-src http://127.0.0.1:9101; worker-src http://127.0.0.1:9101 blob: data:; style-src 'unsafe-inline'; img-src data: blob:; connect-src http://127.0.0.1:9101; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
const inner='<script src="http://127.0.0.1:9101/child.js"></script>';
const APPJS=`const T="http://127.0.0.1:9102/";const at=(ms,f)=>setTimeout(()=>{try{f()}catch(e){top.postMessage("threw "+e.name+" "+String(f).slice(0,40),"*")}},ms);
top.postMessage("main rtc "+typeof RTCPeerConnection,"*");
const mk=(n)=>'<iframe srcdoc="'+${JSON.stringify(inner)}.replaceAll('"','&quot;').replace(".js",".js?"+n)+'"></iframe>';
at(0,()=>{const f=document.createElement("iframe");f.srcdoc=${JSON.stringify(inner)}.replace(".js",".js?direct");document.body.append(f)});
at(50,()=>{document.body.insertAdjacentHTML("beforeend",mk("html"))});
at(100,()=>{const h=document.createElement("div");document.body.append(h);h.attachShadow({mode:"closed"}).innerHTML=mk("shadow")});
at(150,()=>{const h=document.createElement("div");const r=h.attachShadow({mode:"closed"});r.innerHTML=mk("detached-shadow");document.body.append(h)});
at(200,()=>{const h=document.createElement("div");h.setHTMLUnsafe('<p><template shadowrootmode="closed">'+mk("declarative")+'</template></p>');document.body.append(h)});
at(250,()=>{const d=document.implementation.createHTMLDocument();const h=d.createElement("div");const r=h.attachShadow({mode:"closed"});r.innerHTML=mk("otherdoc");document.body.append(h)});
at(300,()=>{const s=document.createElementNS("http://www.w3.org/2000/svg","svg");s.innerHTML='<foreignObject>'+mk("svg")+'</foreignObject>';document.body.append(s)});
at(350,()=>{const o=document.createElement("object");o.data="data:text/html,x";document.body.append(o)});
for(const [i,rel] of ["dns-prefetch","preconnect","prefetch","preload","prerender","modulepreload","icon","manifest","stylesheet"].entries())at(900+i*20,()=>{const l=document.createElement("link");l.rel=rel;l.as="image";l.href=T+rel+"?d=secret";document.head.append(l)});
at(1100,()=>{const l=document.createElement("link");l.rel="x";l.href=T+"late?d=s";document.head.append(l);l.rel="prerender"});
const hint=(n,f)=>at(1120,()=>{const l=document.createElement("link");l.href=T+"hint-"+n+"?d=s";f(l)});
hint("html",l=>{document.body.insertAdjacentHTML("beforeend",'<link rel="pre&#114;ender" href="'+l.href+'">')});
hint("inner",l=>{const d=document.createElement("div");document.body.append(d);d.innerHTML='<LINK rel=prerender href="'+l.href+'">'});
hint("parsed",l=>{const d=new DOMParser().parseFromString('<link rel=prerender href="'+l.href+'">',"text/html");document.body.append(d.querySelector("link"))});
hint("frag",l=>{document.body.append(document.createRange().createContextualFragment('<p><link rel=prerender href="'+l.href+'"></p>'))});
hint("attr",l=>{document.head.append(l);l.setAttribute("REL","prerender")});
hint("attrnode",l=>{l.rel="x";document.head.append(l);l.getAttributeNode("rel").value="prerender"});
hint("nodevalue",l=>{l.rel="x";document.head.append(l);l.getAttributeNode("rel").nodeValue="prerender"});
hint("token",l=>{l.rel="x";document.head.append(l);l.relList.add("prerender")});
hint("tokenvalue",l=>{l.rel="x";document.head.append(l);l.relList.value="prerender"});
hint("clone",l=>{const x=new DOMParser().parseFromString('<link rel=prerender href="'+l.href+'">',"text/html").querySelector("link").cloneNode();document.head.insertBefore(x,null)});
hint("tostring",l=>{let n=0;document.head.append(l);l.setAttribute({toString:()=>n++?"rel":"x"},{toString:()=>n++>1?"prerender":"x"})});
hint("tostring2",l=>{let n=0;document.head.append(l);l.rel={toString:()=>n++?"prerender":"x"}});
at(1200,()=>{const s=document.createElement("script");s.type="speculationrules";s.textContent='{"prefetch":[{"source":"list","urls":["'+T+'spec"],"eagerness":"immediate"}],"prerender":[{"source":"list","urls":["'+T+'spec2"],"eagerness":"immediate"}]}';document.head.append(s)});
at(1300,()=>{document.body.style.background="url("+T+"css)";const v=document.createElement("video");v.poster=T+"poster";v.src=T+"video";document.body.append(v)});
at(1350,()=>{navigator.sendBeacon(T+"beacon","x");fetch(T+"fetch").catch(()=>{});new Image().src=T+"img";});
at(1400,()=>{new EventSource(T+"es");new WebSocket("ws://127.0.0.1:9102/ws")});
at(1420,()=>{const w=new Worker(URL.createObjectURL(new Blob(["fetch('"+T+"worker').catch(()=>{});try{importScripts('"+T+"imp')}catch{}"])));});
at(1450,()=>{const f=document.createElement("form");f.action=T+"form";f.method="post";document.body.append(f);f.submit()});
at(1600,()=>{const m=document.createElement("meta");m.httpEquiv="refresh";m.content="0;url="+T+"meta";document.head.append(m)});
at(1900,()=>{location.href=T+"selfnav?d=secret"});`;
const NAV=`setTimeout(()=>{const a=document.createElement("a");a.href="http://127.0.0.1:9102/ping0";a.ping="http://127.0.0.1:9102/ping";document.body.append(a);a.click()},200);setTimeout(()=>{location.href="http://127.0.0.1:9102/selfnav?d=secret"},900)`;
const WRITE=`const mk=n=>'<iframe srcdoc="'+${JSON.stringify(inner)}.replaceAll('"',"&quot;").replace(".js",".js?"+n)+'"></iframe>';setTimeout(()=>{document.write("<!doctype html><body><p>x</p>"+mk("docwrite"));document.close()},100);setTimeout(()=>{const n=document.createElement("html");n.innerHTML="<body>"+mk("replaceroot")+"</body>";document.replaceChild(n,document.documentElement)},600)`;
const CHILD=`const n=document.currentScript.src.split("?")[1];top.postMessage("CHILD RAN "+n+" rtc="+typeof RTCPeerConnection,"*");try{const p=new RTCPeerConnection({iceServers:[{urls:"stun:127.0.0.1:9103"}]});p.createDataChannel("x");p.createOffer().then(o=>p.setLocalDescription(o))}catch{}`;
let hits,cur="";const hit=w=>hits.add(w);let on=true;
http.createServer((q,s)=>{const u=new URL(q.url,"http://x");
 if(u.pathname==="/shell"){s.writeHead(200,{"Content-Type":"text/html",...(on&&{"Content-Security-Policy":"frame-src http://127.0.0.1:9101"})});return s.end(`<iframe sandbox="allow-scripts allow-forms" src="/app${u.search}"></iframe><script>onmessage=e=>fetch("/said?"+encodeURIComponent(e.data))</script>`)}
 if(u.pathname==="/app"){s.writeHead(200,{"Content-Type":"text/html","Content-Security-Policy":csp,...(on&&{"X-DNS-Prefetch-Control":"off"})});{const page=`<!doctype html><html><head></head><body><div><template shadowrootmode="closed"><iframe srcdoc='<script src="http://127.0.0.1:9101/child.js?static-declarative"></script>'></iframe></template></div><script src="/app.js${u.search}"></script></body></html>`;return s.end(on?withGuard(page,'<script src="/guard.js"></script>'):page)}}
 if(u.pathname.endsWith(".js")){s.writeHead(200,{"Content-Type":"text/javascript","Access-Control-Allow-Origin":"*"});return s.end(u.pathname==="/guard.js"?GUARD:u.pathname==="/child.js"?CHILD:u.search==="?write"?WRITE:u.search==="?nav"?NAV:APPJS)}
 if(u.pathname==="/said")hit("  "+decodeURIComponent(u.search.slice(1)));s.end()}).listen(9101,"127.0.0.1");
http.createServer((q,s)=>{hit("LEAK http "+q.url);s.end("hi")}).listen(9102,"127.0.0.1").on("connection",()=>hit("LEAK connection")).on("upgrade",(q,s)=>{hit("LEAK ws");s.destroy()});
const u=dgram.createSocket("udp4");u.on("message",()=>hit("LEAK webrtc"));u.bind(9103,"127.0.0.1");
for(const name of (process.argv[2]??"chrome,webkit,firefox").split(",")){let b;try{b=name==="iphone"?{newPage:async()=>({goto:async(u)=>execFileSync("xcrun",["simctl","openurl","booted",u]),waitForTimeout:(ms)=>new Promise((r)=>setTimeout(r,ms+4000)),close:async()=>{}}),close:async()=>{}}:name==="chrome"?await pw.chromium.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}):await pw[name].launch()}catch(e){console.log(name,"not available");continue}
 for(const mode of ["","write","nav"])for(on of [false,true]){hits=new Set();const p=await b.newPage();await p.goto("http://127.0.0.1:9101/shell?"+mode);cur=mode;await p.waitForTimeout(2600);await p.close();console.log("==",name,mode||"main",on?"PROTECTED":"today");for(const x of [...hits].sort())console.log(x)}await b.close()}
process.exit()
