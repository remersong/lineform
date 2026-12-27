// Votes are private, so no phone can count them. The server can, and returns only the totals. Only it can write them,
// so every vote is checked.
import { route, type Server } from "@lineform/server";
import { z } from "zod/mini";

const Vote = z.object({ placeId: z.string(), date: z.string() });

export default {
  requests: route({
    "GET /totals/:date": async (_request, ctx) => {
      const totals = await ctx.data.aggregate("votes", { where: { date: ctx.params.date! }, groupBy: "placeId" });
      return Response.json(Object.fromEntries(totals.map((t) => [t.by.placeId, t.count])));
    },
    "POST /vote": async (request, ctx) => {
      if (!ctx.user) return new Response("Sign in", { status: 401 });
      const vote = Vote.safeParse(await request.json());
      if (!vote.success) return Response.json({ message: "Pick a place" }, { status: 400 });
      if (!(await ctx.data.get("places", vote.data.placeId))) return Response.json({ message: "That place is gone" }, { status: 404 });
      // The id is the person and the day, so voting again replaces their vote.
      await ctx.data.set("votes", `${ctx.user.id}_${vote.data.date}`, vote.data, { as: ctx.user.id });
      return Response.json({ ok: true });
    },
  }),
} satisfies Server;
