// Runs at an address Lineform used to have and forwards everything to the current one, so old links keep working
// (docs/renaming.md). From this folder: npx wrangler deploy --name <old name> --var TO:https://<current address>
export default {
  fetch(request, env) {
    const { pathname, search } = new URL(request.url);
    return new Response(null, { status: 308, headers: { Location: env.TO + pathname + search, "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
  },
};
