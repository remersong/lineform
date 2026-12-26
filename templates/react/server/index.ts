// The app's backend. It runs on Lineform's servers, not on people's phones, and the app calls it with
// lineform.server.fetch("/stats"). It acts as the app: it can read and write every document, whatever the collection's
// access mode, so it can do what no single phone can. Add routes here, plus webhooks ("hooks") and scheduled jobs
// ("schedules"); see docs/backends.md.
import { route, type Server } from "@lineform/server";

export default {
  requests: route({
    // Totals across everyone. Notes are private, so no phone can count them all, but the server can (without
    // revealing anyone's notes).
    "GET /stats": async (_request, ctx) => {
      const [notes, board] = await Promise.all([ctx.data.count("notes"), ctx.data.count("board")]);
      return Response.json({ notes, board });
    },
  }),
} satisfies Server;
