# Safe Sync

[Safe Sync](https://safe-sync.wavey.info) manages owners, signing thresholds, proposers and transactions
across chains. Paste a Safe address once to see where it exists and which networks differ.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/0-welcome-dark.png">
  <img src="docs/0-welcome-light.png" width="700" alt="Find your Safe with an address, a Safe link or a saved batch">
</picture>

Choose a target owner list and threshold. Safe Sync builds only the calls each Safe needs, simulates
each transaction on its chain and checks the hash against the Safe contract. You can also repeat a
Transaction Builder batch or manage who can propose transactions.

Share one link with the signers. They can review the calls before connecting a wallet, then confirm
one wallet prompt per Safe. By default the Safe Transaction Service tracks signatures and status.
You can also [collect approvals by link or on-chain](#without-the-safe-service).

### 1. See the drift

Each chain shows the signatures required and total owners. A **5/9** Safe needs five of its nine
owners to sign. Amber marks a different owner list or threshold. Expand the comparison to see who is
missing, who is extra, or how the threshold differs. Select the chains to include and choose **Continue**.

Use **Import batch** to open a saved link from a text file, or drop the file anywhere on the page.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/1-drift-dark.png">
  <img src="docs/1-drift-light.png" width="700" alt="Of 14 chains, four have different owners and Arbitrum has a lower threshold">
</picture>

### 2. Set the target

On **Action**, **Manage owners** starts with the most common owner list and its most common threshold.
To start from another chain, choose a **Reference Safe**. You can undo this choice before your next edit.
Swap, add or remove owners, set the threshold and choose how to collect approvals.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/2-target-dark.png">
  <img src="docs/2-target-light.png" width="700" alt="Nine owners copied from Ethereum, two of them swapped for new addresses, threshold 5 of 9, and approvals collected through the Safe service">
</picture>

### 3. Review each chain's fix

Base was halfway through the rotation, BNB Chain had dropped a signer, Mantle had an extra owner,
and Arbitrum required fewer signatures. Linea already matched, so the batch includes 13 transactions.

Review groups identical calls and lists the simulation result and nonce for each Safe. Switch between
**Decoded** and **Raw** or expand a row for its exact details. Use **Back** to make changes.
These screenshots use local ABI fixtures for the sandbox contracts.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/3-review-dark.png">
  <img src="docs/3-review-light.png" width="700" alt="Review for 13 Safes, showing the decoded functions and arguments for each group">
</picture>

### 4. Sign it in one sitting

Choose **Copy signing link** to share the batch with other signers. To open the same batch yourself,
choose **Propose now**, **Sign now** or **Approve now**, depending on the signature method.

Each signer checks the fingerprint with the sender, connects a wallet and chooses **Sign 13**.
With **Safe API**, signatures also appear in Safe{Wallet}.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/4-sign-dark.png">
  <img src="docs/4-sign-light.png" width="700" alt="Sign 13 transactions. Each Safe has three signatures, with a threshold of four or five">
</picture>

### 5. Execute, and every chain matches

Once a Safe has enough signatures, anyone can choose **Execute** on its row or **Queue all executions**.
The wallet confirms them one at a time and skips networks where the account lacks gas. Once every Safe
has executed, the batch shows a green check and links to the executing transactions.

Open the Safe again to confirm that all chains now share the same owners and threshold.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/5-synced-dark.png">
  <img src="docs/5-synced-light.png" width="700" alt="All 14 chains now match, with five of nine signatures required">
</picture>

### Proposers on every chain too

Proposers can submit transactions without being owners. Choose **Manage proposers** on **Action**
to see who has access. Add a proposer where they're missing, remove them or enter a new address.
Each change needs an owner's signature for that proposer, with no transaction to execute.

The page link includes the proposed changes, so you can send it to an owner for approval.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/6-proposers-dark.png">
  <img src="docs/6-proposers-light.png" width="700" alt="Adding a keeper bot to the three Safes that lack it and a new proposer to all 14">
</picture>

### Without the Safe service

Choose **Private via URL** or **Approve on-chain** under **Signature collection** to keep approvals
off the Safe service. Managing proposers always uses the service.

- **Private via URL.** Connect, sign and choose **Copy link**. The link holds the batch and every
  signature this browser has collected. Send it to the other signers. Your signature stays in this
  browser until you share it. The share step remains highlighted until you copy or save it.

  Once every Safe has the signatures it needs, the steps are connect and **Execute**, which runs each
  Safe in turn, with the link's icons beside them. Which steps to show waits until the Safes are read,
  since a link holding signatures may or may not be complete.

  The signers appear above the list, and each Safe's row shows its count. Use **Add signatures** (+)
  to paste a link or raw signature, or import signatures from a batch file. Safe Sync checks them and
  merges any new ones. Opening a signed link does the same. The browser keeps every
  signature it has seen for a transaction, so opening each signer's link in turn is enough to execute. A link
  or signature for another batch is refused, and a link holding another transaction for a nonce this batch
  uses, a replacement, is named as that. You can do this without a wallet, in any order. **Copy signature**
  copies only the signature data, for someone who already has the batch. Each current owner counts once per
  transaction. A shared link can carry a signature while its chain is offline.

  Links are packed tightly: about 30 characters for each call that names a new address, so a batch of a
  hundred such calls, fully signed, still fits one chat message. A batch too long for that gets a second
  icon, **Save as file**. The file is only the link in a text file: dropped on Safe Sync it opens, and
  dropped on the same batch already open it adds its signatures. If a batch outgrows the address bar,
  **Copy link** still copies all of it.
- **Approve on-chain.** Each signer sends `approveHash(safeTxHash)` to each Safe and pays its gas. Progress
  is read from the Safes themselves, so everyone sees the same count, and anyone can execute a Safe once it
  has enough. An approval still on its way is followed until it confirms, after a reload too, and isn't
  sent twice; if it was dropped, the row lets you approve again.

The choice goes in the link, so it's part of the fingerprint, and a version of Safe Sync that doesn't know it
refuses the link instead of using the Safe service. Links made by earlier versions still open, as the same
batch with the same fingerprint, and are passed on in the current, shorter format; a copy of Safe Sync from
before that format can't open a new link. Before choosing:

- The batch and its signatures sit after the link's `#`, which browsers don't send to the web host. The
  signed address can end up in browser history, and in history sync if it's on. Anyone holding a signed
  link with enough signatures can execute it once its nonce comes up, so only send it through trusted
  channels.
- Your RPC still sees the calldata (hash check, simulation) and, when you execute, the signed transaction.
  Use one you trust for sensitive batches.
- Each Safe's on-chain nonce is used, without checking what's queued in the Safe service or elsewhere.
  Agree on nonces with the other owners.
- On-chain approvals are public as soon as they're sent, and stay on-chain after execution.

Whichever way approvals come back, the link shows what each Safe's transaction does before anyone
connects a wallet. Safe Sync unpacks MultiSend in execution order. It decodes each call, including calls
to the Safe itself, with the ABI [Sourcify](https://sourcify.dev) verified for the target on that chain.
The calldata must match the function's encoding exactly. The
review shows the function, named arguments with exact values (arrays and tuples keep their shape), and
whether Sourcify matched the deployed code exactly or all but its metadata. A proxy without the function
is decoded by the one implementation Sourcify resolves it to, shown beside it and read again for each
review. Anything not decoded is
flagged with its selector, target and bytes. Each call is one numbered line, with the contract named once
above them when they share it; a long list shows its first five with the rest a click away, and **Raw**
shows each call as the bytes it sends. Titles and address labels come from the proposer: they're
context, not proof.

Every review automatically looks up the verified ABI for each contract it needs. Your browser sends
Sourcify the chain, contract address and requested fields. Calldata and signatures stay out of these
requests. Safe Sync decodes the calls locally and reuses fresh cached ABIs. **View verified source**
downloads source files on demand. Safe state and simulations use the configured RPCs.

## Good to know

- **No backend.** The link carries every transaction in its `#` fragment, which browsers never send
  to a server. Your browser reads the chains through public RPCs and talks to the Safe service and
  Sourcify itself.
- **Signatures aren't lost.** They're also kept in your browser and uploaded again whenever you open
  the link. A link batch's signatures are kept apart and never uploaded, even if the same transaction
  turns up in an ordinary link; they're always in the page's address too, so a browser that can't keep
  them loses nothing that was copied.
- **Queued transactions are left alone.** A Safe with something already queued and signed gets the
  next nonce after it, unless you choose to replace one. Review shows what each queued transaction does
  and how many owners have signed it; replacing one takes its nonce and leaves the rest of the queue.
- **A stopped chain isn't signed for.** A chain with no block for six hours, or an RPC stuck on an old
  one, shows as stopped rather than as the Safe it last held.
- **Build transaction** repeats a Safe{Wallet} Transaction Builder batch on each selected Safe.
  Choose **Import JSON**, drop a JSON file into the editor or paste it into **Payload**.
  The info button beside **Payload** opens the format guide. A call given both as `data` and as
  `contractMethod` with its values is refused unless the two match. With **Safe API** selected, you can
  also paste a Safe{Wallet} transaction link.
- **Proposers** can propose a link's transactions; their signature doesn't count toward the threshold.
  Like Safe{Wallet}, Safe Sync lists the ones named for that Safe, not the ones an owner named for all of
  its Safes.
- **No Safe service on a chain?** Signers copy their signatures to the executor by hand.
- **Settings** lets you follow the system theme or choose light or dark. Search chains by name or ID,
  override an RPC or Safe service, add a chain by ID, or enter an optional Safe API key. Preferences
  and overrides are saved in this browser. Changes to endpoints are checked before they're saved.
- **Not supported:** Safe before 1.3.0, contract owners (EIP-1271), WalletConnect, non-zero gas or
  refund fields.

## Try it locally

```bash
bun install
bun run sandbox
```

The sandbox searches its 14 local chains and uses a mock Safe service and test wallet.
Nothing it signs or executes reaches a real network or Safe service. `bun run sandbox:simple` is a 2-of-2 Safe on
local-only chains, for trying your own wallet (remove those networks from it afterwards).

## Develop

```bash
bun test              # unit tests and the sandbox end to end (needs anvil)
CHROME=/path/to/chrome bun test   # also drives the built app itself in headless Chrome
bun run build         # dist/safe-sync.html and its sha256
bun run dev           # build and serve on http://localhost:5173
bun run screenshots   # retake the screenshots above (needs Chrome)
bun scripts/benchmark.ts 5  # time signed links on 14 local chains (needs anvil and CHROME)
```

The benchmark opens a fresh Chrome context for each run. It measures navigation until all 14
signature counts and the verified call summary are in the DOM, then the time to toggle the signature
field through layout. It uses local Safe contracts and a local ABI fixture. Compare medians on the
same machine with the same browser.

`src/safe.ts` is the core: finding Safes, owner sync, hashing, simulation and the link format.
`src/service.ts` is the Safe service client, `src/sharing.ts` the signed links and on-chain approvals,
and `src/app.ts` the UI.

## Host it

It's one static file, so any HTTPS host works (not `file://`, where wallets don't inject). This repo
deploys to Vercel from `main` and serves `dist/safe-sync.html` exactly as committed, so the live file
matches the sha256 the build prints: rebuild and commit `dist` with every change. Don't put a Safe API
key in the build; users paste their own in Settings.
