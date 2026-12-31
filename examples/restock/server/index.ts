import { route, type Server } from "@lineform/server";

type Cleaner = { name: string; pin: string };

export default {
  guests: {
    // Cleaners open the link and type their own PIN, so the list says who marked what, on whichever phone they use.
    async enter({ answers }, ctx) {
      const { items } = await ctx.data.query<Cleaner>("cleaners", { where: { pin: answers.pin ?? "" }, limit: 1 });
      const cleaner = items[0];
      return cleaner ? { id: cleaner.id, name: cleaner.name } : { error: "That PIN isn't right. Check it with whoever sent you the link." };
    },
  },
  // Taking a cleaner off the list also ends their visit on any phone they're using.
  requests: route({
    "DELETE /cleaners/:id": async (_request, ctx) => {
      if (!ctx.user || ctx.user.role === "member") return new Response("Only the owner can do this", { status: 403 });
      await ctx.data.remove("cleaners", ctx.params.id!);
      await ctx.guests.signOut(ctx.params.id!);
      return new Response(null, { status: 204 });
    },
  }),
} satisfies Server;
