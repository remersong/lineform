// Ballot's backend. Votes are private documents, so no phone can see who voted for what, including the app's owner.
// Only this server reads them all: it counts them, keeps one vote per person, hides results until you've voted, shows
// names only on polls asked as named, closes polls when their time is up, and lets only the person who asked close or
// delete a poll. Every write here reaches everyone's screen live (ADR-032).
import { route, type Context, type Doc, type Server } from "@lineform/server";

type Poll = { question: string; options: string[]; closed?: boolean; multi?: boolean; named?: boolean; closesAt?: string | null };
// Older votes have `choice`; newer ones `choices`.
type Vote = { pollId: string; choices?: number[]; choice?: number };

const voteId = (pollId: string, userId: string) => `${pollId}_${userId}`;
const isClosed = (p: Poll) => p.closed === true || (!!p.closesAt && Date.parse(p.closesAt) <= Date.now());

/** Every vote on a poll (pages through), one per person, keeping only valid choices. */
async function votesOn(ctx: Context, poll: Doc<Poll>) {
  const byPerson = new Map<string, number[]>();
  let cursor: string | undefined;
  do {
    const page = await ctx.data.query<Vote>("votes", { where: { pollId: poll.id }, orderBy: "createdAt", limit: 100, cursor });
    for (const v of page.items) {
      const picked = (v.choices ?? (v.choice === undefined ? [] : [v.choice])).filter((c) => Number.isInteger(c) && c >= 0 && c < poll.options.length);
      if (picked.length) byPerson.set(v.ownerId, [...new Set(picked)]);
    }
    cursor = page.nextCursor;
  } while (cursor);
  return byPerson;
}

/** What the caller may see: results once they've voted or the poll is closed; who picked what only on named polls. */
async function view(ctx: Context, poll: Doc<Poll>) {
  const votes = await votesOn(ctx, poll);
  const closed = isClosed(poll);
  const mine = ctx.user ? (votes.get(ctx.user.id) ?? null) : null;
  const show = mine !== null || closed;
  const counts = poll.options.map(() => 0);
  const names: string[][] = poll.options.map(() => []);
  for (const [person, picked] of votes) {
    for (const c of picked) {
      counts[c]!++;
      names[c]!.push(person);
    }
  }
  return {
    id: poll.id,
    question: poll.question,
    options: poll.options,
    multi: poll.multi === true,
    named: poll.named === true,
    closesAt: poll.closesAt ?? null,
    closed,
    askedBy: poll.ownerId,
    createdAt: poll.createdAt,
    canManage: canManage(ctx, poll),
    voters: votes.size,
    /** Who has voted (never what, unless the poll is named). */
    votedBy: [...votes.keys()],
    myChoices: mine,
    results: show ? counts : null,
    /** Who picked each option, on named polls once results show. */
    pickedBy: show && poll.named ? names : null,
  };
}

const canManage = (ctx: Context, poll: Doc<Poll>) => !!ctx.user && (poll.ownerId === ctx.user.id || ctx.user.role !== "member");
const bad = (message: string, status = 400) => Response.json({ message }, { status });

export default {
  requests: route({
    "GET /polls": async (_req, ctx) => {
      const page = await ctx.data.query<Poll>("polls", { orderBy: "-createdAt", limit: 50 });
      return Response.json(await Promise.all(page.items.map((p) => view(ctx, p))));
    },

    "POST /polls": async (req, ctx) => {
      if (!ctx.user) return bad("Sign in", 401);
      const body = (await req.json()) as { question?: unknown; options?: unknown; multi?: unknown; named?: unknown; closesAt?: unknown };
      const question = typeof body.question === "string" ? body.question.trim() : "";
      const options = Array.isArray(body.options) ? body.options.map((o) => String(o).trim()).filter(Boolean) : [];
      if (!question || question.length > 200) return bad("Ask a question (up to 200 characters)");
      if (options.length < 2 || options.length > 8) return bad("Give 2 to 8 options");
      if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return bad("Each option should be different");
      let closesAt: string | null = null;
      if (typeof body.closesAt === "string") {
        const t = Date.parse(body.closesAt);
        if (!Number.isFinite(t) || t <= Date.now()) return bad("The end time should be in the future");
        closesAt = new Date(t).toISOString();
      }
      const poll = await ctx.data.insert<Poll>(
        "polls",
        { question, options: options.map((o) => o.slice(0, 80)), multi: body.multi === true, named: body.named === true, closesAt },
        { as: ctx.user.id },
      );
      return Response.json(await view(ctx, poll), { status: 201 });
    },

    "POST /polls/:id/vote": async (req, ctx) => {
      if (!ctx.user) return bad("Sign in", 401);
      const poll = await ctx.data.get<Poll>("polls", ctx.params.id!);
      if (!poll) return bad("That poll is gone", 404);
      if (isClosed(poll)) return bad("This poll is closed", 409);
      const { choices } = (await req.json()) as { choices?: unknown };
      const picked = Array.isArray(choices) ? [...new Set(choices)] : [];
      if (!picked.length || !picked.every((c) => Number.isInteger(c) && (c as number) >= 0 && (c as number) < poll.options.length))
        return bad("Pick one of the options");
      if (!poll.multi && picked.length > 1) return bad("Pick just one");
      // One vote per person: the vote's id is the poll plus the voter, so voting again changes it.
      await ctx.data.set<Vote>("votes", voteId(poll.id, ctx.user.id), { pollId: poll.id, choices: picked as number[] }, { as: ctx.user.id });
      return Response.json(await view(ctx, poll));
    },

    "DELETE /polls/:id/vote": async (_req, ctx) => {
      if (!ctx.user) return bad("Sign in", 401);
      const poll = await ctx.data.get<Poll>("polls", ctx.params.id!);
      if (!poll) return bad("That poll is gone", 404);
      if (isClosed(poll)) return bad("This poll is closed", 409);
      await ctx.data.remove("votes", voteId(poll.id, ctx.user.id));
      return Response.json(await view(ctx, poll));
    },

    "POST /polls/:id/close": async (_req, ctx) => {
      const poll = await ctx.data.get<Poll>("polls", ctx.params.id!);
      if (!poll) return bad("That poll is gone", 404);
      if (!canManage(ctx, poll)) return bad("Only the person who asked can close it", 403);
      return Response.json(await view(ctx, await ctx.data.update<Poll>("polls", poll.id, { closed: true })));
    },

    "DELETE /polls/:id": async (_req, ctx) => {
      const poll = await ctx.data.get<Poll>("polls", ctx.params.id!);
      if (!poll) return new Response(null, { status: 204 });
      if (!canManage(ctx, poll)) return bad("Only the person who asked can delete it", 403);
      // Votes are private, so only the server can clean them up.
      for (;;) {
        const page = await ctx.data.query<Vote>("votes", { where: { pollId: poll.id }, limit: 100 });
        if (!page.items.length) break;
        await Promise.all(page.items.map((v) => ctx.data.remove("votes", v.id)));
      }
      await ctx.data.remove("polls", poll.id);
      return new Response(null, { status: 204 });
    },
  }),
} satisfies Server;
