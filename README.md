# Lineform

Personal software, without infrastructure. Lineform is a place to build, run and share small apps. Each app gets storage, sign-in, sharing, live sync and hosting from the platform, and can be written by a person or by an AI agent.

**[Try it](https://lineform.remersong.workers.dev)** · [Architecture](docs/architecture.md) · [Security model](docs/security.md) · [Decisions](docs/decisions.md)

![Pedalboard, an app built on Lineform, open in a browser](demos/stills/web-library.jpg)

## What's in it

| | |
|---|---|
| **API** | Hono on Cloudflare Workers, with D1 (SQLite), KV and Durable Objects |
| **Web** | React, Vite, Tailwind. Includes a code editor and in-browser builds |
| **iPhone** | SwiftUI, with each app in its own web view |
| **Mac** | Electron, syncing apps to local folders with live preview |
| **For AI tools** | A command line tool and an MCP server that create and publish apps |

## The interesting problems

**Running code nobody has reviewed.** Apps are isolated from each other and from the shell. An app never holds an account credential, only a 15-minute token for one app, one user and one role. The server takes the app and user from that token, never from the request. The [threat model](docs/security.md) also lists what isn't solved.

**Never building on the server.** Builds run on the developer's own device: native esbuild in the command line tool, esbuild-wasm in the browser. The server only validates and stores the result. Published versions never change, so rolling back means pointing at an older one.

**Live data that respects permissions.** A Durable Object per app tells clients only *which* collection changed. They then refetch through the normal access rules, so a live update can't leak an item.

**Small bundles.** React, the SDK and the UI kit are built once and shared by every app.

## Run it

Needs pnpm and the Node version in `.nvmrc`.

```sh
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # dev sign-in: any email works
pnpm --filter @lineform/web build
cd apps/api
pnpm db:migrate:local
pnpm dev                                           # http://localhost:8787
```

`pnpm typecheck && pnpm test` from the root runs the type checks and 360+ tests, as CI does.

## Finding your way around

- `apps/`: the API and the web, iPhone and Mac clients
- `packages/`: the SDK, UI kit, builder, command line tool and shared contracts
- `examples/`: real apps built on Lineform
- `docs/`: start with [product](docs/product.md), then [architecture](docs/architecture.md) and the [roadmap](docs/roadmap.md)

The name [may change](docs/renaming.md).

Copyright © 2026 Rob Glazer. The code is here to read; no license is granted to reuse it.
