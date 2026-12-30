// The recordings on the landing page and /demo (apps/web/public/films). Safari only plays a video it can ask for in pieces, and
// Workers' static assets always send the whole file, so films come through here.
import { Hono } from "hono";
import type { AppEnv } from "./env";

export const filmRoutes = new Hono<AppEnv>();

filmRoutes.get("/:file", async (c) => {
  const file = await c.env.ASSETS.fetch(new URL(`/films/${encodeURIComponent(c.req.param("file"))}`, c.req.url));
  // A name that doesn't exist gets the web shell's page.
  if (!/^(video|image)\//.test(file.headers.get("Content-Type") ?? "")) return c.notFound();
  return inPieces(file, c.req.header("Range"));
});

/** The part of a file that a Range header asks for, or all of it. */
export async function inPieces(file: Response, range: string | undefined): Promise<Response> {
  const headers = new Headers(file.headers);
  headers.set("Accept-Ranges", "bytes");
  headers.set("Cache-Control", "public, max-age=86400");
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  if (!file.ok || !asked || (!asked[1] && !asked[2])) return new Response(file.body, { status: file.status, headers });

  const all = await file.arrayBuffer();
  const size = all.byteLength;
  const from = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2])); // "-500" is the last 500 bytes
  const to = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  headers.set("Content-Range", `bytes ${from}-${to}/${size}`);
  headers.set("Content-Length", String(to - from + 1));
  return new Response(all.slice(from, to + 1), { status: 206, headers });
}
