/* Mike's account on the clean server: friends, apps with history, data, a draft and a change request. */
import fs from "fs"; import { execFile } from "child_process"; import { promisify } from "util"; import { createRequire } from "module";
const run = promisify(execFile), S = process.env.DEMO_WORK, R = process.env.HOME + "/Desktop/Projects/Software/GitHub/euclid", P = process.env.HOME + "/Desktop/Projects/Software/Web/PersonalSite", B = "http://localhost:8798", home = S + "/rec/home";
const esb = fs.readdirSync(R + "/node_modules/.pnpm").find((d) => /^esbuild@/.test(d)); const { build } = createRequire(R + "/node_modules/.pnpm/" + esb + "/node_modules/esbuild/x.js")("esbuild");
await build({ entryPoints: [P + "/src/lineform/data.js"], bundle: true, format: "esm", platform: "node", outfile: S + "/rec/data.mjs", logLevel: "error" }); const D = await import(S + "/rec/data.mjs");
const call = async (tok, method, path, body) => { const r = await fetch(B + path, { method, headers: { "content-type": "application/json", ...(tok && { authorization: "Bearer " + tok }) }, body: body && JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t.slice(0, 200)}`); return t ? JSON.parse(t) : null; };
const shows = Object.fromEntries(fs.readFileSync(S + "/posters.txt", "utf8").trim().split("\n").map((l) => l.split(" ")));
const who = {}; for (const p of D.people) { const s = await call(null, "POST", "/v1/auth/dev-login", { email: p.id + "@example.com", displayName: p.name, surface: "cli" }); const token = s.token ?? s.session?.token; const me = await call(token, "GET", "/v1/me"); if (!me.ageGroup) await call(token, "POST", "/v1/me/age", { born: "1990-05" }); who[p.id] = { token, id: me.id }; }
const mike = who.mike.token; fs.mkdirSync(home + "/.config/lineform", { recursive: true }); fs.writeFileSync(home + "/.config/lineform/config.json", JSON.stringify({ apiUrl: B, token: mike, email: "mike@example.com" }));
for (const a of (await call(mike, "GET", "/v1/apps")).owned) await call(mike, "DELETE", "/v1/apps/" + a.id);
const src = { "good-dog": R + "/examples/good-dog", pedalboard: R + "/examples/pedalboard", "window-seat": R + "/examples/window-seat", "et-tu": R + "/examples/et-tu", marquee: S + "/lf/apps/marquee" }, ids = {};
const cli = (dir, ...a) => run("node", [R + "/packages/cli/bin/lineform.mjs", ...a], { cwd: dir, env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home + "/.config" } });
await Promise.all(Object.entries(src).map(async ([slug, from]) => {
  const dir = `${S}/rec/apps/${slug}`; fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(from, dir, { recursive: true, filter: (f) => !/node_modules|\.lineform$|\.csv$/.test(f) });
  const m = JSON.parse(fs.readFileSync(dir + "/lineform.json")), made = await call(mike, "POST", "/v1/apps", { name: m.name, icon: m.icon, color: m.color }); ids[slug] = (made.app ?? made).id;
  await cli(dir, "link", ids[slug]); const go = (msg, live = true) => cli(dir, "deploy", "-m", msg, ...(live ? ["--promote"] : []), "--force");
  if (slug === "good-dog") { const css = dir + "/src/index.css", now = fs.readFileSync(css, "utf8"); fs.writeFileSync(css, now.replaceAll("#e5262b", "#b3541e")); await go("First version"); fs.writeFileSync(css, now); await go("Red collar"); await go("Ask before a second dinner"); fs.writeFileSync(css, now.replaceAll("#e5262b", "#1f5fd0")); }
  else await go("First version");
}));
const add = (slug, k, role = "member") => call(mike, "POST", `/v1/apps/${ids[slug]}/members`, { email: k + "@example.com", role }).catch((e) => console.log("member", slug, k, e.message));
await add("good-dog", "lola"); for (const k of ["lola", "theo", "priya"]) await add("et-tu", k);
for (const k of ["lola", "theo", "priya"]) { const l = await call(who[k].token, "GET", "/v1/invitations"); for (const v of Object.values(l).flat().filter((x) => x?.id)) await call(who[k].token, "POST", `/v1/invitations/${v.id}`, { accept: true }); }
for (const k of ["lola", "theo", "priya"]) { try { const f = await call(mike, "POST", "/v1/friends/requests", { to: who[k].id }); await call(who[k].token, "POST", `/v1/friends/requests/${who.mike.id}/accept`, {}); } catch (e) { console.log("friend", k, e.message); } }
for (const [slug, ks] of [["good-dog", ["lola"]], ["et-tu", ["lola", "theo", "priya"]]]) for (const k of ks) await call(who[k].token, "PATCH", `/v1/apps/${ids[slug]}/permissions`, { profile: true });
const all = D.everything(), tokens = {}, tok = async (slug, k) => (tokens[slug + k] ??= call(who[k].token, "POST", `/v1/apps/${ids[slug]}/launch`, {}).then((l) => l.appToken?.token ?? l.appToken)), swap = (o) => JSON.parse(D.people.reduce((t, p) => t.replaceAll(`_${p.id}"`, `_${who[p.id].id}"`), JSON.stringify(o)));
let n = 0, bad = 0; for (const [slug, cols] of Object.entries(all)) for (const [c, docs] of Object.entries(cols)) await Promise.all(docs.map(async ({ id, ownerId, createdAt, updatedAt, ...d }) => { const key = c === "profiles" ? who[id].id : JSON.parse(swapId(id)); try { await call(await tok(slug, ownerId), "PUT", `/v1/data/${c}/${encodeURIComponent(key)}`, slug === "marquee" ? { ...d, poster: shows[d.imdbId] ?? d.poster } : swap(d)); n++; } catch (e) { if (!bad++) console.log("data", slug, c, e.message); } }));
function swapId(id) { return JSON.stringify(swap({ a: id }).a); }
await call(who.lola.token, "POST", `/v1/apps/${ids["good-dog"]}/requests`, { text: "Could it remind me at 6 if nobody has fed him?" });
fs.writeFileSync(S + "/rec/ids.json", JSON.stringify({ ids, who })); console.log("saved", n, "failed", bad, Object.keys(ids).join(" "));
