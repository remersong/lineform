// The app's backend. It runs on Lineform's servers, not on people's phones, and the app calls it with
// lineform.server.fetch("/stats"). It acts as the app: it can read and write what people share in it,
// so it can do what no single phone can. Add routes here, plus webhooks ("hooks") and scheduled jobs
// ("schedules"); see docs/backends.md.
import { route, type Server } from "@lineform/server";

export default {
  requests: route({
    // How many notes everyone has shared. Private ones aren't counted: only the person who wrote them can have the server read
    // them (ctx.data.as), unless lineform.json says otherwise with "serverReads".
    "GET /stats": async (_request, ctx) => Response.json({ board: await ctx.data.count("board") }),
  }),
} satisfies Server;
