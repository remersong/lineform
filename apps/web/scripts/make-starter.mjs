// The template, built and packed into one page, so the app on /start runs at once instead of being built in the browser.
// public/starter/app.txt: start/Starter.tsx puts the site's own address in place of ORIGIN and runs it in a sandbox. The iPhone app has a copy inside (StarterApp.swift). It's .txt so nobody opens it as a page of ours.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const ORIGIN = "https://starter.invalid";
const root = path.resolve(import.meta.dirname, "../../..");
const { register } = await import(createRequire(`${root}/packages/cli/package.json`).resolve("tsx/esm/api"));
register();
const { buildFolder } = await import(`${root}/packages/local/src/index.ts`);
const { previewDocument } = await import(`${root}/packages/shell-kit/src/preview-document.ts`);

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

const work = mkdtempSync(path.join(tmpdir(), "lineform-starter-"));
try {
  cpSync(`${root}/templates/react`, work, { recursive: true, filter: (f) => !/node_modules|\.lineform$/.test(f) });
  const { result } = await buildFolder(work);
  if (!result.ok) throw new Error(`The template doesn't build:\n${result.errors.join("\n")}`);
  const html = previewDocument(result.files, ORIGIN).replace(/<head>/i, (head) => head + MEMORY);
  if (!html.includes(ORIGIN)) throw new Error("The packed template doesn't name the site it talks to, so its address can't be filled in");
  const out = path.resolve(import.meta.dirname, "../public/starter");
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "app.txt"), html);
  console.log(`starter app: ${Math.round(html.length / 1024)} KB`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(0); // the builder keeps Node running otherwise
