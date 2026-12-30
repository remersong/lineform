import { describe, expect, it } from "vitest";
import { inPieces } from "../src/films";

const film = () => new Response("0123456789", { headers: { "Content-Type": "video/mp4" } });
const ask = async (range?: string) => {
  const res = await inPieces(film(), range);
  return { status: res.status, range: res.headers.get("Content-Range"), body: new TextDecoder().decode(await res.arrayBuffer()) };
};

describe("films", () => {
  it("sends the piece a browser asks for", async () => {
    expect(await ask("bytes=0-1")).toEqual({ status: 206, range: "bytes 0-1/10", body: "01" });
    expect(await ask("bytes=4-")).toEqual({ status: 206, range: "bytes 4-9/10", body: "456789" });
    expect(await ask("bytes=-3")).toEqual({ status: 206, range: "bytes 7-9/10", body: "789" });
    expect(await ask("bytes=8-99")).toEqual({ status: 206, range: "bytes 8-9/10", body: "89" });
  });

  it("sends all of it without a range, and refuses one past the end", async () => {
    expect(await ask()).toEqual({ status: 200, range: null, body: "0123456789" });
    expect(await ask("bytes=10-")).toEqual({ status: 416, range: "bytes */10", body: "" });
  });
});
