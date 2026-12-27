import { describe, expect, it } from "vitest";
import { signIn } from "./helpers";
import { accept, add, makeApp, open, server } from "./sharing-helpers";

// The isolate is reused between callers, so nothing about a caller may stay in it.
describe("one version's server, many callers", () => {
  it("each call gets its own group, one after another and at the same time", async () => {
    const owner = await signIn("owner");
    const guest = await signIn("guest");
    const appId = await makeApp(owner, "groups", { notes: { access: "shared" } });
    // An invite to the app itself, so the guest gets a group of their own.
    const invite = (await server(await open(owner, appId), appId, "invitesCreate", { spaceId: null })) as { url: string };
    expect((await accept(guest, invite.url.split("/invite/")[1]!)).status).toBeLessThan(300);
    const [o, g] = [await open(owner, appId), await open(guest, appId)];
    const group = (token: string) => (JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { space: string }).space;
    expect(group(o)).not.toBe(group(g));
    await add(o, "notes", { text: "the owner's group only" });
    expect(await server(o, appId, "count", "notes")).toBe(1);
    expect(await server(g, appId, "count", "notes")).toBe(0);
    expect((await server(g, appId, "whoami")).space).toBe(group(g));
    const mixed = await Promise.all(Array.from({ length: 10 }, (_, i) => server(i % 2 ? g : o, appId, "count", "notes")));
    expect(mixed).toEqual(Array.from({ length: 10 }, (_, i) => (i % 2 ? 0 : 1)));
  });
});
