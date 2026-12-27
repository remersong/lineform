import { describe, expect, it } from "vitest";
import { addMember, answer, call, fakeBundle, signIn, uploadBundle } from "./helpers";
import { shareName } from "./sharing-helpers";

type User = Awaited<ReturnType<typeof signIn>>;

/** An app owned by `owner`, live with this sharing setting (undefined: the default). */
async function appWith(owner: User, sharing?: unknown) {
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Turns" } })).json;
  const manifest = JSON.stringify({ name: "Turns", collections: { chores: { access: "shared" } }, ...(sharing !== undefined && { sharing }) });
  const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": manifest, "src/main.tsx": "" } } })).json;
  expect(dep.id, JSON.stringify(dep)).toBeTruthy();
  await uploadBundle(owner.token, dep.id, await fakeBundle());
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  return app;
}
const invite = async (by: User, appId: string) => (await call("POST", `/v1/apps/${appId}/invites`, { token: by.token, body: { role: "member" } })).json.url.split("/invite/")[1] as string;
const join = (u: User, token: string) => call("POST", `/v1/invites/${token}/accept`, { token: u.token });
/** Who someone has met through apps: suggested as friends, or friends already (ADR-036). */
const names = async (u: User) => {
  const r = (await call("GET", "/v1/friends", { token: u.token })).json as Record<"friends" | "suggestions", { name: string }[]>;
  return [...r.friends, ...r.suggestions].map((c) => c.name.split("-")[0]).sort();
};
async function befriend(a: User, b: User) {
  const url = (await call("POST", "/v1/friends/link", { token: a.token })).json.url as string;
  await call("POST", `/v1/friends/link/${url.split("/").pop()}`, { token: b.token });
}

describe("connections (ADR-033)", () => {
  it("everyone (the default): joining makes you known to whoever shared it, not to strangers in the app", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin);
    expect((await join(alex, await invite(robin, app.id))).status).toBe(201);
    expect((await join(sam, await invite(robin, app.id))).status).toBe(201);
    expect(await names(sam)).toEqual(["robin"]);
    expect((await call("GET", "/v1/connections", { token: alex.token })).json.connections).toEqual([]); // friends only
    await befriend(robin, alex);
    await call("PATCH", "/v1/me", { token: robin.token, body: { showApps: true } });
    const list = (await call("GET", "/v1/connections", { token: alex.token })).json.connections;
    expect(list[0].apps.map((a: { name: string }) => a.name)).toEqual(["Turns"]);
    expect(JSON.stringify(list)).not.toContain("@"); // names only, no emails
  });

  it("pairs: joining connects you only with whoever shared it", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin, "pairs");
    await addMember(robin, app.id, alex, "admin");
    await join(sam, await invite(alex, app.id)); // Alex shared it with Sam
    expect(await names(sam)).toEqual(["alex"]);
    expect(await names(robin)).toEqual(["alex"]);
  });

  it("solo: the app can't be shared with members", async () => {
    const [robin, alex] = [await signIn("robin"), await signIn("alex")];
    const app = await appWith(robin, "solo");
    const res = await call("POST", `/v1/apps/${app.id}/members`, { token: robin.token, body: { email: alex.email, role: "member" } });
    expect(res.status).toBe(403);
  });

  it("removing a connection sticks, and sharing with a friend is one call", async () => {
    const [robin, alex] = [await signIn("robin"), await signIn("alex")];
    const first = await appWith(robin);
    await join(alex, await invite(robin, first.id));
    const second = await appWith(robin);
    // Having met isn't enough; once they're friends, sharing the second app takes no email.
    expect((await call("POST", `/v1/apps/${second.id}/members`, { token: robin.token, body: { accountId: alex.accountId, role: "member" } })).status).toBe(404);
    await befriend(robin, alex);
    expect((await call("POST", `/v1/apps/${second.id}/members`, { token: robin.token, body: { accountId: alex.accountId, role: "member" } })).status).toBe(201);
    await answer(alex, second.id);
    // Strangers can't be added by id.
    const stranger = await signIn("stranger");
    expect((await call("POST", `/v1/apps/${second.id}/members`, { token: robin.token, body: { accountId: stranger.accountId, role: "member" } })).status).toBe(404);
    // Alex removes Robin; a third shared app doesn't reconnect them.
    expect((await call("DELETE", `/v1/connections/${robin.accountId}`, { token: alex.token })).status).toBe(204);
    const third = await appWith(robin);
    await join(alex, await invite(robin, third.id));
    expect(await names(alex)).toEqual([]);
  });

  it("choose: the sharer can make it just them, and the joiner picks who else", async () => {
    const [robin, alex, sam, dana] = [await signIn("robin"), await signIn("alex"), await signIn("sam"), await signIn("dana")];
    const app = await appWith(robin, { connect: "everyone", choose: ["sharer", "joiner"] });
    await join(alex, await invite(robin, app.id));
    await join(sam, await invite(robin, app.id));
    expect(await names(sam)).toEqual(["alex", "robin"]);

    // The sharer picks "just me": Dana connects only with Robin, and isn't offered anyone else.
    const justMe = (await call("POST", `/v1/apps/${app.id}/invites`, { token: robin.token, body: { role: "member", connect: "sharer" } })).json.url.split("/invite/")[1];
    expect((await call("GET", `/v1/invites/${justMe}`, { token: dana.token })).json.connectChoices).toBeNull();
    await join(dana, justMe);
    expect(await names(dana)).toEqual(["robin"]);

    // The joiner chooses: offered Alex and Sam, picks Alex.
    const casey = await signIn("casey");
    const link = await invite(robin, app.id);
    const view = (await call("GET", `/v1/invites/${link}`, { token: casey.token })).json;
    expect(view.connectChoices.map((p: { name: string }) => p.name.split("-")[0]).sort()).toEqual(["alex", "dana", "sam"]);
    await call("POST", `/v1/invites/${link}/accept`, { token: casey.token, body: { connectWith: [alex.accountId] } });
    expect(await names(casey)).toEqual(["alex", "robin"]);

    // Apps that don't let the sharer choose refuse it.
    const plain = await appWith(robin);
    expect((await call("POST", `/v1/apps/${plain.id}/invites`, { token: robin.token, body: { role: "member", connect: "sharer" } })).status).toBe(400);
  });

  it("codes and asking to join", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin);
    const made = (await call("POST", `/v1/apps/${app.id}/invites`, { token: robin.token, body: { role: "member", code: true, needsApproval: true } })).json;
    expect(made.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    // Typed in lower case without the dash still works.
    const typed = made.code.replace("-", "").toLowerCase();
    expect((await call("GET", `/v1/invites/code/${typed}`, { token: alex.token })).json).toMatchObject({ needsApproval: true, app: { id: app.id } });
    const asked = await call("POST", `/v1/invites/code/${typed}/accept`, { token: alex.token });
    expect(asked.status).toBe(202);
    expect(asked.json.pending).toBe(true);
    expect((await call("POST", `/v1/apps/${app.id}/launch`, { token: alex.token, body: {} })).status).toBe(404); // not in yet

    const requests = (await call("GET", `/v1/apps/${app.id}/join-requests`, { token: robin.token })).json.requests;
    expect(requests.map((r: { person: { name: string } }) => r.person.name.split("-")[0])).toEqual(["alex"]);
    await call("POST", `/v1/apps/${app.id}/join-requests/${requests[0].id}`, { token: robin.token, body: { approve: true } });
    expect((await call("POST", `/v1/apps/${app.id}/launch`, { token: alex.token, body: {} })).status).toBe(200);
    expect(await names(alex)).toEqual(["robin"]);

    // Declined: nothing happens; and only admins see requests.
    await call("POST", `/v1/invites/code/${typed}/accept`, { token: sam.token });
    expect((await call("GET", `/v1/apps/${app.id}/join-requests`, { token: alex.token })).status).toBe(403);
    const [samReq] = (await call("GET", `/v1/apps/${app.id}/join-requests`, { token: robin.token })).json.requests;
    await call("POST", `/v1/apps/${app.id}/join-requests/${samReq.id}`, { token: robin.token, body: { approve: false } });
    expect((await call("POST", `/v1/apps/${app.id}/launch`, { token: sam.token, body: {} })).status).toBe(404);
    expect((await call("GET", `/v1/invites/code/ZZZZ-ZZZZ`, { token: sam.token })).status).toBe(404);
  });

  it("pairs: people in the app can ask to connect, and the other accepts", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin, "pairs");
    await join(alex, await invite(robin, app.id));
    await join(sam, await invite(robin, app.id));
    expect(await names(alex)).toEqual(["robin"]); // not connected with Sam

    // In the app, Alex sees Sam is in it but not connected.
    for (const u of [alex, sam]) await shareName(u, app.id);
    const alexApp = (await call("POST", `/v1/apps/${app.id}/launch`, { token: alex.token, body: {} })).json.appToken;
    const people = (await call("GET", "/v1/members", { token: alexApp })).json.members as { name: string; connection: string }[];
    expect(people.find((p) => p.name.startsWith("sam"))!.connection).toBe("none");

    expect((await call("POST", "/v1/connections/requests", { token: alex.token, body: { to: sam.accountId, appId: app.id } })).json.status).toBe("requested");
    const pending = (await call("GET", "/v1/connections/requests", { token: sam.token })).json;
    expect(pending.incoming.map((r: { name: string; app: string }) => [r.name.split("-")[0], r.app])).toEqual([["alex", "Turns"]]);
    expect((await call("POST", `/v1/connections/requests/${alex.accountId}/accept`, { token: sam.token })).json.status).toBe("connected");
    expect(await names(sam)).toEqual(["alex", "robin"]);

    // Strangers can't be asked: you have to share the app.
    const stranger = await signIn("stranger");
    expect((await call("POST", "/v1/connections/requests", { token: alex.token, body: { to: stranger.accountId, appId: app.id } })).status).toBe(404);
  });

  it("asking someone who already asked you connects you straight away; declining clears it", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin, "pairs");
    await join(alex, await invite(robin, app.id));
    await join(sam, await invite(robin, app.id));
    await call("POST", "/v1/connections/requests", { token: alex.token, body: { to: sam.accountId, appId: app.id } });
    expect((await call("POST", "/v1/connections/requests", { token: sam.token, body: { to: alex.accountId, appId: app.id } })).json.status).toBe("connected");
    const other = await appWith(robin, "pairs");
    await join(alex, await invite(robin, other.id));
    const dana = await signIn("dana");
    await join(dana, await invite(robin, other.id));
    await call("POST", "/v1/connections/requests", { token: dana.token, body: { to: alex.accountId, appId: other.id } });
    expect((await call("DELETE", `/v1/connections/requests/${dana.accountId}`, { token: alex.token })).status).toBe(204);
    expect((await call("GET", "/v1/connections/requests", { token: dana.token })).json.outgoing).toEqual([]);
  });

  it("members can bring people in when the app lets everyone invite, but only as members", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin); // together: everyone can invite
    await join(alex, await invite(robin, app.id));
    expect((await call("POST", `/v1/apps/${app.id}/invites`, { token: alex.token, body: { role: "member" } })).status).toBe(201);
    expect((await call("POST", `/v1/apps/${app.id}/invites`, { token: alex.token, body: { role: "admin" } })).status).toBe(403);
    expect((await call("POST", `/v1/apps/${app.id}/members`, { token: alex.token, body: { email: sam.email, role: "member" } })).status).toBe(201);
    expect((await answer(sam, app.id)).status).toBe(200);
    const people = (await call("GET", `/v1/apps/${app.id}/people`, { token: alex.token })).json;
    expect(people.canInvite).toBe(true);
    expect(people.people.map((p: { connection: string }) => p.connection).sort()).toEqual(["none", "none", "you"]);
    expect(people.connections).toBe(false); // connecting means nothing here, so the people screen doesn't offer it

    const locked = await appWith(robin, { invite: "admins" });
    await join(alex, await invite(robin, locked.id));
    expect((await call("POST", `/v1/apps/${locked.id}/invites`, { token: alex.token, body: { role: "member" } })).status).toBe(403);
    expect((await call("GET", `/v1/apps/${locked.id}/people`, { token: alex.token })).json.canInvite).toBe(false);
  });
});

describe("spaces (ADR-033)", () => {
  const launch = async (u: User, appId: string, spaceId?: string) => (await shareName(u, appId), await call("POST", `/v1/apps/${appId}/launch`, { token: u.token, body: spaceId ? { spaceId } : {} })).json;
  const titles = async (appToken: string) => ((await call("POST", "/v1/data/chores/query", { token: appToken, body: {} })).json.items as { title: string }[]).map((d) => d.title);
  const add = (appToken: string, title: string) => call("POST", "/v1/data/chores", { token: appToken, body: { title } });

  it("two households in one app never see each other's data or people", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin, "spaces");

    const r = await launch(robin, app.id);
    expect(r.space.name).toMatch(/'s$/); // a personal space, made on first open
    expect(r.role).toBe("owner");
    await add(r.appToken, "Robin's dishes");

    // Alex gets the app with a space of their own (the app is shared, not Robin's data).
    const own = (await call("POST", `/v1/apps/${app.id}/invites`, { token: robin.token, body: { role: "member", ownSpace: true } })).json;
    expect((await join(alex, own.url.split("/invite/")[1])).status).toBe(201);
    const a = await launch(alex, app.id);
    expect(a.space.id).not.toBe(r.space.id);
    expect(await titles(a.appToken)).toEqual([]);
    await add(a.appToken, "Alex's laundry");
    expect(await titles(r.appToken)).toEqual(["Robin's dishes"]);

    // Sam joins Robin's space: sees Robin's data, and Robin, but not Alex.
    await join(sam, await invite(robin, app.id));
    const s = await launch(sam, app.id);
    expect(s.space.id).toBe(r.space.id);
    expect(await titles(s.appToken)).toEqual(["Robin's dishes"]);
    const members = (await call("GET", "/v1/members", { token: s.appToken })).json.members.map((m: { name: string }) => m.name.split("-")[0]).sort();
    expect(members).toEqual(["robin", "sam"]);
    expect(await names(sam)).toEqual(["robin"]);

    // A space you're not in doesn't exist for you.
    expect((await call("POST", `/v1/apps/${app.id}/launch`, { token: alex.token, body: { spaceId: r.space.id } })).status).toBe(404);
  });

  it("apps can list and make spaces; a session stays in the space it opened", async () => {
    const robin = await signIn("robin");
    const app = await appWith(robin, "spaces");
    const first = await launch(robin, app.id);
    const made = (await call("POST", "/v1/spaces", { token: first.appToken, body: { name: "Our flat" } })).json;
    expect(made).toMatchObject({ name: "Our flat", role: "owner" });
    const list = (await call("GET", "/v1/spaces", { token: first.appToken })).json.spaces;
    expect(list.map((x: { name: string; current: boolean }) => [x.name, x.current]).sort()).toEqual([["Our flat", false], [first.space.name, true]].sort());
    const flat = await launch(robin, app.id, made.id);
    await add(flat.appToken, "Flat chore");
    expect(await titles(first.appToken)).toEqual([]);
    // Refreshing keeps the space asked for; without one it's the space opened last.
    expect((await call("POST", `/v1/apps/${app.id}/token`, { token: robin.token, body: { spaceId: first.space.id } })).json.space.id).toBe(first.space.id);
    expect((await call("POST", `/v1/apps/${app.id}/token`, { token: robin.token, body: {} })).json.space.id).toBe(first.space.id);
    // Apps with one group have no spaces.
    const plain = await appWith(robin);
    const p = await launch(robin, plain.id);
    expect(p.space).toBeUndefined();
    expect((await call("POST", "/v1/spaces", { token: p.appToken, body: { name: "x" } })).status).toBe(403);
  });

  it("leaving: the last person out takes the space's data with them; an owner leaving hands it on", async () => {
    const [robin, sam] = [await signIn("robin"), await signIn("sam")];
    const app = await appWith(robin, "spaces");
    const r = await launch(robin, app.id);
    await join(sam, await invite(robin, app.id));
    expect((await call("DELETE", `/v1/apps/${app.id}/spaces/${r.space.id}/members/me`, { token: robin.token })).status).toBe(204);
    expect((await call("GET", `/v1/apps/${app.id}/spaces`, { token: sam.token })).json.spaces[0]).toMatchObject({ id: r.space.id, role: "owner", people: 1 });
    expect((await call("DELETE", `/v1/apps/${app.id}/spaces/${r.space.id}/members/me`, { token: sam.token })).status).toBe(204);
    expect((await call("GET", `/v1/apps/${app.id}/spaces`, { token: sam.token })).json.spaces).toEqual([]);
  });
});

describe("circles (ADR-033)", () => {
  const launch = async (u: User, appId: string) => (await shareName(u, appId), await call("POST", `/v1/apps/${appId}/launch`, { token: u.token, body: {} })).json.appToken as string;
  const post = (t: string, title: string) => call("POST", "/v1/data/chores", { token: t, body: { title } });
  const seen = async (t: string) => ((await call("POST", "/v1/data/chores/query", { token: t, body: {} })).json.items as { title: string }[]).map((d) => d.title).sort();

  it("you see your own data and your in-app connections', and connecting inside the app opens it up", async () => {
    const [robin, alex, sam, dana] = [await signIn("robin"), await signIn("alex"), await signIn("sam"), await signIn("dana")];
    // Alex and Dana know each other from another app; that mustn't open up this one.
    const other = await appWith(robin);
    await join(alex, await invite(robin, other.id));
    await join(dana, await invite(robin, other.id));

    const app = await appWith(robin, "circles");
    for (const u of [alex, sam, dana]) await join(u, await invite(robin, app.id));
    const [r, a, s, d] = [await launch(robin, app.id), await launch(alex, app.id), await launch(sam, app.id), await launch(dana, app.id)];
    await post(r, "robin"); await post(a, "alex"); await post(s, "sam"); await post(d, "dana");

    expect(await seen(r)).toEqual(["alex", "dana", "robin", "sam"]); // connected with everyone they shared with
    expect(await seen(a)).toEqual(["alex", "robin"]); // not Dana, though they're Lineform connections
    expect(await seen(s)).toEqual(["robin", "sam"]);

    // Sam's documents are invisible to Alex, by id too.
    const samDoc = (await call("POST", "/v1/data/chores/query", { token: s, body: {} })).json.items.find((x: { title: string }) => x.title === "sam");
    expect((await call("GET", `/v1/data/chores/${samDoc.id}`, { token: a })).status).toBe(404);

    // In the app, Alex sees Dana as already known on Lineform but not connected here, and asks.
    const members = (await call("GET", "/v1/members", { token: a })).json.members as { name: string; connection: string }[];
    expect(members.find((m) => m.name.startsWith("dana"))!.connection).toBe("none");
    await call("POST", "/v1/connections/requests", { token: alex.token, body: { to: sam.accountId, appId: app.id } });
    expect((await call("GET", "/v1/members/requests", { token: s })).json.incoming.map((x: { name: string }) => x.name.split("-")[0])).toEqual(["alex"]);
    await call("POST", `/v1/connections/requests/${alex.accountId}/accept`, { token: sam.token });
    expect(await seen(a)).toEqual(["alex", "robin", "sam"]);

    // Disconnecting in this app stops it here; the Lineform connection stays.
    expect((await call("DELETE", `/v1/connections/${sam.accountId}/apps/${app.id}`, { token: alex.token })).status).toBe(204);
    expect(await seen(a)).toEqual(["alex", "robin"]);
    expect(await names(alex)).toContain("sam");
  });
});

