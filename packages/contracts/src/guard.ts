// What keeps an app's page from sending data where its security policy can't stop it (ADR-053, docs/security.md). Tried against a real browser by
// packages/contracts/scripts/try-guard.mjs: run that after changing anything here.

/**
 * Runs before anything else in an app's page. Three ways out aren't covered by a security policy: a connection to any address (WebRTC), a fresh
 * frame, which would have that back, and link hints that load another site. Libraries that look for these find them missing, as in older browsers.
 *
 * Frames start loading a moment after they're added, so watching for them is soon enough. Link hints load at once, so whatever adds
 * elements or HTML is checked first. Built-in functions are kept before the app can change them.
 */
export const GUARD = String.raw`(()=>{"use strict";
const g=globalThis,fix=(o,k,d)=>{try{Object.defineProperty(o,k,{...d,configurable:false})}catch{}};
for(const k of ["RTCPeerConnection","webkitRTCPeerConnection","mozRTCPeerConnection","RTCDataChannel","RTCIceTransport","RTCDtlsTransport","WebTransport","TCPSocket","UDPSocket"]){try{delete g[k]}catch{}fix(g,k,{value:undefined,writable:false})}
const doc=g.document;if(!doc)return;
const un=f=>Function.prototype.call.bind(f),of=Object.getOwnPropertyDescriptor,apply=Reflect.apply;
const E=Element.prototype,N=Node.prototype,D=Document.prototype,F=DocumentFragment.prototype,H=HTMLLinkElement.prototype;
const type=un(of(N,"nodeType").get),all=un(E.querySelectorAll),allF=un(F.querySelectorAll),allD=un(D.querySelectorAll),matches=un(E.matches),remove=un(E.remove),set=un(E.setAttribute),del=un(E.removeAttribute),test=un(RegExp.prototype.test),lower=un(String.prototype.toLowerCase),root=un(of(E,"shadowRoot").get),inner=of(E,"innerHTML"),content=un(of(HTMLTemplateElement.prototype,"content").get),make=un(D.createElement);
const inert=doc.implementation.createHTMLDocument("");
const HINT='link[rel~="prerender" i],link[rel~="prefetch" i],link[rel~="preconnect" i],link[rel~="dns-prefetch" i]',BAD='iframe,frame,object,embed,portal,fencedframe,script[type="speculationrules" i],meta[http-equiv="refresh" i],'+HINT;
const drop=e=>{if(matches(e,"iframe,frame"))set(e,"srcdoc","");if(matches(e,"link"))del(e,"rel");remove(e)};
const within=n=>{const t=type(n);return t===1?all(n,BAD):t===11?allF(n,BAD):[]};
const clean=n=>{if(n===null||typeof n!=="object"||!(n instanceof Node))return;const t=type(n);if(t===1&&matches(n,HINT))del(n,"rel");if(t===1||t===11)for(const e of within(n))drop(e)};
const html=v=>{const s=""+v;if(!test(/<(link|i?frame|object|embed|script|meta|portal|fencedframe)/i,s))return s;const t=make(inert,"template");apply(inner.set,t,[s]);const list=allF(content(t),BAD);if(!list.length)return s;for(const e of list)drop(e);return apply(inner.get,t,[])};
const wrap=(o,k,before)=>{const f=o&&o[k];if(typeof f==="function")fix(o,k,{writable:false,enumerable:true,value:{[k](...a){before(a,this);return apply(f,this,a)}}[k]})};
const nodes=a=>{for(const n of a)clean(n)};
for(const k of ["appendChild","insertBefore","replaceChild"])wrap(N,k,nodes);
for(const P of [E,D,F,CharacterData.prototype,g.DocumentType&&DocumentType.prototype])for(const k of ["append","prepend","before","after","replaceWith","replaceChildren","insertAdjacentElement","moveBefore"])if(P&&Object.hasOwn(P,k))wrap(P,k,nodes);
wrap(Range.prototype,"insertNode",nodes);wrap(Range.prototype,"surroundContents",nodes);
wrap(E,"insertAdjacentHTML",a=>{a[1]=html(a[1])});
wrap(D,"execCommand",a=>{if(lower(""+a[0])==="inserthtml")a[2]=html(a[2])});
for(const [P,k] of [[E,"innerHTML"],[E,"outerHTML"],[ShadowRoot.prototype,"innerHTML"]]){const d=of(P,k);if(d)fix(P,k,{enumerable:true,get:d.get,set(v){apply(d.set,this,[v===null?"":html(v)])}})}
const noHint=v=>{const s=""+v;return badRel(s)?"":s},badRel=s=>test(/prerender|prefetch|preconnect/i,s),isLink=e=>e instanceof HTMLLinkElement;
const rel=of(H,"rel");fix(H,"rel",{enumerable:true,get:rel.get,set(v){apply(rel.set,this,[noHint(v)])}});
wrap(E,"setAttribute",(a,e)=>{if(isLink(e)){a[0]=""+a[0];if(lower(a[0])==="rel")a[1]=noHint(a[1])}});
wrap(E,"setAttributeNS",(a,e)=>{if(isLink(e))a[2]=noHint(a[2])});
const value=of(Attr.prototype,"value");
for(const k of ["setAttributeNode","setAttributeNodeNS"])wrap(E,k,(a,e)=>{if(isLink(e)&&badRel(apply(value.get,a[0],[])))apply(value.set,a[0],[""])});
for(const k of ["setNamedItem","setNamedItemNS"])wrap(NamedNodeMap.prototype,k,a=>{if(badRel(apply(value.get,a[0],[])))apply(value.set,a[0],[""])});
const owner=un(of(Attr.prototype,"ownerElement").get);
fix(Attr.prototype,"value",{enumerable:true,get:value.get,set(v){apply(value.set,this,[isLink(owner(this))?noHint(v):v])}});
for(const k of ["nodeValue","textContent"]){const d=of(N,k);fix(N,k,{enumerable:true,get:d.get,set(v){apply(d.set,this,[this instanceof Attr?noHint(v):v])}})}
for(const k of ["add","toggle","replace"])wrap(DOMTokenList.prototype,k,a=>{for(let i=0;i<a.length;i++)if(typeof a[i]!=="boolean"){a[i]=""+a[i];if(badRel(a[i]))a[i]="none"}});
const tokens=of(DOMTokenList.prototype,"value");fix(DOMTokenList.prototype,"value",{enumerable:true,get:tokens.get,set(v){apply(tokens.set,this,[noHint(v)])}});
for(const k of ["write","writeln"])fix(D,k,{writable:false,value(){}});
for(const [o,k] of [[E,"setHTMLUnsafe"],[ShadowRoot.prototype,"setHTMLUnsafe"],[Document,"parseHTMLUnsafe"]])if(k in o)fix(o,k,{value:undefined,writable:false});
const MO=MutationObserver,observe=un(MO.prototype.observe),seen=new WeakSet,has=un(WeakSet.prototype.has),add=un(WeakSet.prototype.add);
const look=e=>{const r=root(e);if(r)watch(r)};
const check=n=>{if(type(n)!==1)return;if(matches(n,BAD))return drop(n);look(n);for(const e of all(n,BAD))drop(e);for(const e of all(n,"*"))look(e)};
const watch=r=>{if(has(seen,r))return;add(seen,r);observe(new MO(l=>{for(const m of l)if(m.type==="attributes"){if(matches(m.target,BAD))drop(m.target)}else for(const n of m.addedNodes)check(n)}),r,{childList:true,subtree:true,attributes:true,attributeFilter:["rel","http-equiv","type"]});for(const e of type(r)===9?allD(r,BAD):allF(r,BAD))drop(e)};
const attach=E.attachShadow;fix(E,"attachShadow",{writable:false,enumerable:true,value:function attachShadow(o){const r=apply(attach,this,[o]);watch(r);return r}});
watch(doc)})()`;

/**
 * Puts the guard first in a page, right after the doctype, so nothing of the app's runs before it. Hidden parts written into the page
 * itself (declarative shadow roots) would be out of its sight, so they become ordinary templates.
 */
export function withGuard(html: string, script: string) {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? "";
  return `${doctype}${script}${html.slice(doctype.length).replace(/shadowrootmode/gi, "data-shadowrootmode")}`;
}
