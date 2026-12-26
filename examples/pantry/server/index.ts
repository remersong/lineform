// Pantry's backend. Anyone in a household can tick off or remove any item, which the "shared" access mode doesn't
// allow from phones (people change only their own documents), so those go through here. In a "spaces" app the
// server acts inside the caller's space: ctx.data never sees another household's list.
import { route, type Server } from "@euclid/server";

export default {
  requests: route({
    "POST /items/:id/toggle": async (_request, ctx) => {
      const item = await ctx.data.get<{ got: boolean }>("items", ctx.params.id!);
      if (!item) return new Response("No such item", { status: 404 });
      return Response.json(await ctx.data.update("items", item.id, { got: !item.got }));
    },
    "DELETE /items/:id": async (_request, ctx) => {
      await ctx.data.remove("items", ctx.params.id!);
      return new Response(null, { status: 204 });
    },
    /** Clears everything ticked off, for after the shop. */
    "POST /clear": async (_request, ctx) => {
      const { items } = await ctx.data.query("items", { where: { got: true }, limit: 100 });
      await Promise.all(items.map((i) => ctx.data.remove("items", i.id)));
      return Response.json({ cleared: items.length });
    },
  }),
} satisfies Server;
