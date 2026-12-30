# Lineform

> The name may change: see `docs/renaming.md`.

Personal software, without infrastructure. Lineform is a native iOS hub (plus a web shell for desktop) that runs
small, user-owned web apps. Each app gets data storage, auth, sharing and hosting from the platform, and can be
built by a person or by an AI agent (Claude Code, or Claude.ai through an MCP connector).

## Docs

| Doc | What it covers |
|---|---|
| [docs/product.md](docs/product.md) | Vision, principles, users, scope, non-goals |
| [docs/architecture.md](docs/architecture.md) | System overview, components, request flows, build pipeline, hosting |
| [docs/ios.md](docs/ios.md) | App Store constraints and the iOS hub design |
| [docs/app-store.md](docs/app-store.md) | Checklist for getting the iPhone hub through App Review |
| [docs/data-model.md](docs/data-model.md) | Database schema (written for Postgres, mapped to D1) and the document model |
| [docs/sdk.md](docs/sdk.md) | App manifest, `@lineform/sdk`, bridge protocol |
| [docs/api.md](docs/api.md) | HTTP API contracts |
| [docs/cli-mcp.md](docs/cli-mcp.md) | CLI commands and MCP tools for agents |
| [docs/people.md](docs/people.md) | Accounts, sharing, groups and connections |
| [docs/backends.md](docs/backends.md) | Apps' own server code |
| [docs/data-privacy.md](docs/data-privacy.md) | The plan for keeping people's data private from an app's owner |
| [docs/renaming.md](docs/renaming.md) | What changing the name touches |
| [docs/security.md](docs/security.md) | Isolation model and threat model |
| [docs/decisions.md](docs/decisions.md) | Decision register and ADRs |
| [docs/deploy.md](docs/deploy.md) | Production setup, deploying, Google sign-in |
| [docs/roadmap.md](docs/roadmap.md) | What is next, and later |

Apps built on Lineform are in [examples](examples/README.md), and recordings of it are in [demos](demos/README.md).

Start with `product.md`, then `architecture.md`, then `roadmap.md`.

Working on the platform? `CLAUDE.md` has the repo layout, commands and conventions, for people as well as agents.
