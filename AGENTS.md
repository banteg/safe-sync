# Safe Sync

For requests to prepare or propose a transaction, start with [docs/agents.md](docs/agents.md), the source of `/llms.txt`. Return a private, unsigned `#draft/` link ending in `/signing%20link` unless the user requests another method. Leave the wallet disconnected. Skip the build and browser check. Safe Sync runs live checks when the reviewer chooses **Review**.

For changes to the app, see [CLAUDE.md](CLAUDE.md) and the [development notes](README.md#develop). After editing the guide, run `bun run build` and `bun test test/agents.test.ts`. Keep the published `dist/llms.txt` in sync.

## UI copy

Don’t narrate the screen. Put the action where it applies. Use familiar icons with accessible names when their meaning is clear.
