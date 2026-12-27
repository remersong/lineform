# @lineform/api

The Lineform API: a Hono app on Cloudflare Workers with D1 and KV (Workers Paid, ADR-031). Contracts are in
`docs/api.md`.

## Local development
```sh
cp .dev.vars.example .dev.vars     # DEV_AUTH=1 enables POST /v1/auth/dev-login
pnpm db:migrate:local
pnpm dev                           # http://localhost:8787
```
Sign in locally without Google:
```sh
curl -s localhost:8787/v1/auth/dev-login -H 'content-type: application/json' \
  -d '{"email":"you@example.com","surface":"ios"}'      # → { token }
curl -s localhost:8787/v1/me -H "authorization: Bearer <token>"
```

## Tests
`pnpm test` runs Vitest inside workerd (`@cloudflare/vitest-plugin`) against a local D1 with the real migrations.

## Layout
| File | What |
|---|---|
| `src/index.ts` | App wiring, `/v1/me`, `/v1/tokens` |
| `src/auth.ts` | Credential resolution (session cookie/bearer, CLI token), `requireAccount`, dev login, logout |
| `src/tokens.ts` | Opaque token generation and hashing, app-token JWTs |
| `src/apps.ts` | Apps CRUD and membership checks |
| `src/errors.ts` | Error shape and Zod parsing helpers |
| `migrations/` | D1 schema (`docs/data-model.md` mapped to SQLite) |
