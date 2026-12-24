# Safe Sync

Paste a Safe address into [Safe Sync](https://safe-sync.wavey.info) to see where it's deployed
and what differs across chains.

Safe Sync works as a static page. It compresses calldata in your browser and embeds transactions
and collected signatures in self-contained links. An optional Cloudflare Worker adds signing rooms.

## Features

- Sync owners and signing thresholds across chains, skipping Safes that already match.
- Sign transactions privately by link, with an optional access code.
- Add or remove proposers across multiple Safes.
- Repeat a Transaction Builder batch on multiple chains.
- Review decoded calls and simulate transactions without connecting a wallet.
- Track proposals in Safe{Wallet} or approve transactions on-chain.

The [agent guide](https://safe-sync.wavey.info/llms.txt) shows how to prepare unsigned drafts for review.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/1-drift-dark.png">
  <img src="docs/1-drift-light.png" width="700" alt="Five chains differ from Ethereum. BNB Chain is missing an owner and Arbitrum requires one fewer signature.">
</picture>

## Review and sign

Share one signing link for the batch. Check the chain, Safe, nonce, targets, amounts and calls
for each transaction. Use trusted RPCs for simulation because they receive the transaction data.

**Manage owners** defaults to **Safe API** and **Build transaction** defaults to **Private via URL**.
With **Private via URL**, each owner signs and shares the updated link. This skips
the Safe service queue, so coordinate nonces with the other owners. Anyone with the link can read
it unless you require a separate code. Anyone with enough signatures can execute each transaction
independently when its nonce is current.

On hosts with **signing rooms**, choose **Private via URL → Review → Create room**. Share the
same short link once. Each new wallet signature syncs automatically. Cloudflare can read the batch,
owner lists and signatures. Anyone with the original link can retrieve later signatures and execute
at quorum. Rooms expire after seven days. **Save file** keeps a self-contained copy.

## Develop

Run `bun install` first. The sandbox and integration tests require Anvil.

- `bun run sandbox` starts local chains and a test wallet at http://localhost:8600.
- `bun run dev` serves the app at http://localhost:5173 using live networks.
- `bun test` runs the suite. Set `CHROME` to a Chrome or Chromium executable to include browser tests.
- `bun run build` writes `dist/safe-sync.html` and `dist/llms.txt`.

Vercel serves the committed `dist/` from `main`. Rebuild and commit the output when the app or
[agent guide](docs/agents.md) changes.

For the optional room host, see [Worker setup and tests](worker/README.md). Static hosts keep the
existing link workflow and make no room requests.
