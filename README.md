# Safe Sync

Paste a Safe address into [Safe Sync](https://safe-sync.wavey.info) to compare owners and signing
thresholds across chains. Choose a target owner list and threshold. Safe Sync prepares only the
changes each Safe needs.

You can also manage proposers or repeat a Transaction Builder batch across Safes.
The [agent guide](https://safe-sync.wavey.info/llms.txt) shows how to prepare unsigned drafts for review.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/1-drift-dark.png">
  <img src="docs/1-drift-light.png" width="700" alt="Five chains differ from Ethereum. BNB Chain is missing an owner and Arbitrum requires one fewer signature.">
</picture>

## Review and sign

Share one signing link for the batch. Owners can review and simulate each transaction before
connecting a wallet. Check the chain, Safe, nonce, targets, amounts and calls. Use trusted RPCs
for simulation because they receive the transaction data.

With **Private via URL** (the default), each owner signs and shares the updated link. This skips
the Safe service queue, so coordinate nonces with the other owners. Anyone with the link can read
it unless you require a separate code. Anyone with enough signatures can execute each transaction
independently when its nonce is current.

## Develop

Run `bun install` first. The sandbox and integration tests require Anvil.

- `bun run sandbox` starts local chains and a test wallet at http://localhost:8600.
- `bun run dev` serves the app at http://localhost:5173 using live networks.
- `bun test` runs the suite. Set `CHROME` to a Chrome or Chromium executable to include browser tests.
- `bun run build` writes `dist/safe-sync.html` and `dist/llms.txt`.

Vercel serves the committed `dist/` from `main`. Rebuild and commit the output when the app or
[agent guide](docs/agents.md) changes.
