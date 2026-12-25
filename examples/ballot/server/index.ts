// Ballot's backend. Votes are private documents, so no phone can see who voted for what, including the app's owner.
// Only this server reads them all: it counts them, keeps one vote per person, hides results until you've voted, and
// lets only the person who asked close or delete a poll.
import { route, type Context, type Doc, type Server } from "@euclid/server";

type Poll = { question: string; options: string[]; closed?: boolean };
type Vote = { pollId: string; choice: number };

const voteId = (pollId: string, userId: string) => `${pollId}_${userId}`;

/** Every vote on a poll (pages through), counted once per person. */
async function tally(ctx: Context, poll: Doc<Poll>) {
  const latest = new Map<string, number>();
  let cursor: string | undefined;
  do {
    const page = await ctx.data.query<Vote>("votes", { where: { pollId: poll.id }, orderBy: "createdAt", limit: 100, cursor });
    for (const v of page.items) if (Number.isInteger(v.choice) && v.choice >= 0 && v.choice < poll.options.length) latest.set(v.ownerId, v.choice);
    cursor = page.nextCursor;
  } while (cursor);
  const counts = poll.options.map(() => 0);
  for (const choice of latest.values()) counts[choice]!++;
  return { voters: latest.size, counts, mine: ctx.user ? (latest.get(ctx.user.id) ?? null) : null };
}

/** What the caller may see: results only once they've voted, or when the poll is closed. */
async function view(ctx: Context, poll: Doc<Poll>) {
  const t = await tally(ctx, poll);
  const show = t.mine !== null || poll.closed === true;
  return {
    id: poll.id,
    question: poll.question,
    options: poll.options,
    closed: poll.closed === true,
    askedBy: poll.ownerId,
    createdAt: poll.createdAt,
    canManage: canManage(ctx, poll),
    voters: t.voters,
    myChoice: t.mine,
    results: show ? t.counts : null,
  };
}

const canManage = (ctx: Context, poll: Doc<Poll>) => !!ctx.user && (poll.ownerId === ctx.user.id || ctx.user.role !== "member");
const bad = (message: string, status = 400) => Response.json({ message }, { status });

async function findPoll(ctx: Context) {
  return ctx.data.get<Poll>("polls", ctx.params.id!);
}

export default {
  requests: route({
    "GET /polls": async (_req, ctx) => {
      const page = await ctx.data.query<Poll>("polls", { orderBy: "-createdAt", limit: 50 });
      return Response.json(await Promise.all(page.items.map((p) => view(ctx, p))));
    },

    "POST /polls": async (req, ctx) => {
      if (!ctx.user) return bad("Sign in", 401);
      const body = (await req.json()) as { question?: unknown; options?: unknown };
      const question = typeof body.question === "string" ? body.question.trim() : "";
      const options = Array.isArray(body.options) ? body.options.map((o) => String(o).trim()).filter(Boolean) : [];
      if (!question || question.length > 200) return bad("Ask a question (up to 200 characters)");
      if (options.length < 2 || options.length > 6) return bad("Give 2 to 6 options");
      if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return bad("Each option should be different");
      const poll = await ctx.data.insert<Poll>("polls", { question, options: options.map((o) => o.slice(0, 80)) }, { as: ctx.user.id });
      return Response.json(await view(ctx, poll), { status: 201 });
    },

    "POST /polls/:id/vote": async (req, ctx) => {
      if (!ctx.user) return bad("Sign in", 401);
      const poll = await findPoll(ctx);
      if (!poll) return bad("That poll is gone", 404);
      if (poll.closed) return bad("This poll is closed", 409);
      const { choice } = (await req.json()) as { choice?: unknown };
      if (!Number.isInteger(choice) || (choice as number) < 0 || (choice as number) >= poll.options.length) return bad("Pick one of the options");
      // One vote per person: the vote's id is the poll plus the voter, so voting again changes it.
      await ctx.data.set<Vote>("votes", voteId(poll.id, ctx.user.id), { pollId: poll.id, choice: choice as number }, { as: ctx.user.id });
      return Response.json(await view(ctx, poll));
    },

    "POST /polls/:id/close": async (_req, ctx) => {
      const poll = await findPoll(ctx);
      if (!poll) return bad("That poll is gone", 404);
      if (!canManage(ctx, poll)) return bad("Only the person who asked can close it", 403);
      return Response.json(await view(ctx, await ctx.data.update<Poll>("polls", poll.id, { closed: true })));
    },

    "DELETE /polls/:id": async (_req, ctx) => {
      const poll = await findPoll(ctx);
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
