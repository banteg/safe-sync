# Safe Sync

[Safe Sync](https://safe-sync.wavey.info) manages owners, signing thresholds, proposers and transactions
across chains. Paste a Safe address once to see where it exists and which networks differ.

Agents can [read the guide](https://safe-sync.wavey.info/llms.txt) to prepare requests for human review.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/0-welcome-dark.png">
  <img src="docs/0-welcome-light.png" width="700" alt="Find your Safe with an address, a Safe link or a saved batch">
</picture>

Choose a target owner list and threshold. Safe Sync builds only the calls each Safe needs, simulates
each transaction on its chain and checks the hash against the Safe contract. You can also repeat a
Transaction Builder batch or manage who can propose transactions.

Share one link with the signers. They can review the calls before connecting a wallet, then confirm
one wallet prompt per Safe. New drafts default to [**Private via URL**](#without-the-safe-service).
Choose **Safe API** to track proposals and signatures in Safe{Wallet}, as shown below.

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

Choose **Review** and check the RPC shown for each chain. The pencil opens that chain's RPC field
in Settings. Confirm with **Simulate** to send the transaction data to those endpoints.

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

Each signer opens the link and selects the batch title (↓) to inspect the calls. **Simulate** checks
them from the Safe without connecting a wallet or sending the collected signatures. A predicted
revert shows the reason when available and requires **Sign anyway** to proceed. An unavailable RPC
or a pending earlier nonce leaves the outcome unknown. Results can change as the chain advances.

Connect a wallet and choose **Sign 13**. The signing page shows a fixed batch. If you opened it from your own draft,
use browser Back to return to Review.
With **Safe API**, submitted proposals and signatures appear in Safe{Wallet}. Anyone with access to
the [Safe Transaction Service](https://docs.safe.global/reference-sdk-api-kit/getpendingtransactions)
can look up pending proposals by Safe address. Use **Private via URL** to keep a batch off that queue.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/4-sign-dark.png">
  <img src="docs/4-sign-light.png" width="700" alt="Sign 13 transactions. Each Safe has three signatures, with a threshold of four or five">
</picture>

### 5. Execute, and every chain matches

Once a Safe has enough signatures, anyone can choose **Execute** on its row or **Queue all executions**.
Confirm the RPCs again to run the final simulation and gas estimate with the signatures.
The wallet confirms executions one at a time. Safe Sync skips networks where the account lacks gas. Once every Safe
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
Long lists use **Save as file**. Drop the file on Safe Sync to review the changes.
Check the full Safe and proposer addresses before approving. Labels can come from the link.
Each new add or remove request prompts the owner again. Managing proposers uses the Safe service.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/6-proposers-dark.png">
  <img src="docs/6-proposers-light.png" width="700" alt="Adding a keeper bot to the three Safes that lack it and a new proposer to all 14">
</picture>

### Without the Safe service

Private drafts and signing links open without reconnecting a remembered wallet. You can review and
share an unsigned batch while disconnected. If you're an owner and ready to approve the calls,
choose **Sign now**, sign and use **Copy signed link** to post the signed link in the group chat. Other
owners can check your signature against each transaction you signed. If you want everyone to review
first, **Copy signing link** shares an unsigned proposal.

Either link opens in one click. No separate code, account or fingerprint exchange is required.
Each owner reviews the calls, connects a wallet, signs and uses **Copy signed link** to send the updated
link back to the group.

The link carries the batch and collected signatures after `#`. Browsers omit this
[fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) when requesting the page.
Safe Sync has no link directory or lookup endpoint. Anyone who gets a complete one-click link can
read it. That includes anyone with access to a forwarded message, clipboard or synced browser history.
Once enough owners have signed, anyone holding those signatures can execute the transaction when
its nonce is current. Deleting a message cannot revoke a copy.

- **Collect signatures.** Open each signer's link in the same browser or use **Add signatures** (+).
  Safe Sync merges signatures in any order and counts each current owner once per transaction.
  Select the signature count to see who signed. **Copy link** beside **Connect** or **Sign**
  includes all collected signatures. For a batch with several transactions, each row shows its own threshold.
  For a one-click batch, **Batch details** (ⓘ) also lets you copy just the signature data.
- **Large batches.** Safe Sync counts the full signing link against
  [Telegram's 4,096-character message limit](https://core.telegram.org/bots/api#sendmessage).
  It compresses the calls in your browser. Repeated calls and contract deployments often shrink most.
  Opening an older one-click link can shorten it for sharing without changing the transactions or
  signatures. An access code binds the exact batch bytes.
  When every transaction has the same number of signatures, Safe Sync can omit repeated row numbers
  to fit the message. Compact links require a current build. Reload an older tab or update a saved
  copy of the app if it reports an unsupported batch version. If the link still exceeds the limit,
  use **Save file** beside **Connect** or **Sign**, or **Save signed file** after signing.
  Drop the file on Safe Sync to open it or merge its signatures.
- **Optional encryption.** Select **Require code** in **Review** if a leaked link alone must be
  unreadable. This only helps if the code stays separate from the link. Safe Sync encrypts the
  batch and signatures with
  [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams). The URL changes to
  `#private/…` and changes again as signatures are added. The same code unlocks those updates and
  checks the original batch. Keep it to reopen the link after a reload. The app keeps it in tab memory,
  encrypts local signature copies and disables raw signature export. Old links remain readable as before.
- **Approve on-chain** is another way to skip the service. Each owner sends `approveHash(safeTxHash)`
  to each Safe and pays gas. Approvals are public and remain on-chain. Safe Sync follows pending
  approvals across reloads and lets you retry a dropped transaction.

Both methods use the Safe's on-chain nonce without consulting the service queue. Coordinate nonces
with other owners. Opening, unlocking or refreshing a signing link reads Safe state and contract code
without sending the proposed calldata to an RPC. Before simulation or hash verification, Safe Sync
shows the RPC host for each chain. Only the confirmed endpoints receive the transaction data.
A successful preview also covers verification of the same transaction at the same endpoint on
that page. Execution requires separate confirmation because it sends collected signatures too.

Use RPCs you trust. Safe reads and simulations skip off-chain gateways. Resolving an ENS name you
enter while composing can use its resolver's gateway. Executed transactions are public.

### How to check a signing link

Open Safe Sync at a trusted address. Check the chain, Safe, nonce, targets, amounts and calls against
what the group agreed to. Select the batch title with the down arrow to jump to the calls.
A whole unsigned link can be replaced with another valid proposal. The link
alone cannot identify its sender. For an independent check, open **Batch details** (ⓘ) beside the title.
Click the fingerprint to copy its full value and compare it with the proposer through a trusted channel. The displayed
fingerprint is the first 128 bits of the full 256-bit value. It covers the ordered transactions and
collection method. Older links show a longer fingerprint here than in older releases.

Safe Sync builds the review from the transaction bytes, ignoring shared titles, labels and draft text.
It shows each call in order on the signing page. **Raw** shows each call's bytes. For one transaction,
select a call's checkmark to inspect its verified ABI and source. Open **Transaction details** below
the calls for the hashes and full transaction data. For multiple transactions, expand a Safe's row
to inspect that transaction. Before signing, approving or executing, the app checks the chain,
Safe state and [transaction hash](https://docs.safe.global/reference-smart-account/transactions/getTransactionHash)
even after a successful preview. The URL, encryption and other owners' signatures do not change this hash. A signature for changed
calldata does not count. Each owner signs individual Safe transactions. These signatures do not bind
the group of transactions together or enforce execution order across Safes.

The app accepts ordinary calls and zero-value delegatecalls to supported MultiSendCallOnly contracts.
It checks their runtime code against [Safe deployments](https://github.com/safe-global/safe-deployments)
and requires ordinary calls with explicit nonzero targets inside the batch.

Ordinary signing links automatically look up verified ABIs. Access-code links and **Private via URL**
drafts use fresh cached ABIs until you choose **Decode with Sourcify** to look up missing details.
[Sourcify](https://sourcify.dev) receives the chain, contract address and requested
fields. Decoding happens locally. The app checks the function encoding against the original bytes,
identifies proxy implementations and shows undecoded bytes. Select **Source** to load verified code
on demand. Even a matching ABI cannot establish what a call will do when it executes.

**Decoded** opens recognized nested calls in order. Safe Sync uses the same contract's ABI for
`multicall` entries and each encoded target's ABI for supported Safe, MultiSend and Multicall3 calls.
Fold a group with its chevron. An amber triangle counts unresolved calls inside it. Select a byte
count to inspect a long argument. **Raw** always shows the original calldata. A warning appears
if decoding would exceed four nested levels or 128 inner calls per transaction.

For a verified `safeCreate2(bytes32,bytes)` call to the
[Immutable Create2 Factory](https://etherscan.io/address/0x0000000000FFe8B47B3e2130213B802212439497#code),
**Predicted address** shows the [CREATE2 address](https://eips.ethereum.org/EIPS/eip-1014) computed
locally from the factory, salt and initialization code. Deployment can still revert.

## Good to know

- **Local storage.** Private drafts stay in memory. This browser can remember signatures for the same
  transaction, separately for link and service batches. Service signatures may be sent again when a
  service batch opens. Save or share your updated link before closing the page, especially if browser
  storage is unavailable.
- **Safe API checks the queue.** A Safe with something already queued and signed gets the
  next nonce after it, unless you choose to replace one. Review shows what each queued transaction does
  and how many owners have signed it; replacing one takes its nonce and leaves the rest of the queue.
- **A stopped chain isn't signed for.** A chain with no block for six hours, or an RPC stuck on an old
  one, shows as stopped rather than as the Safe it last held.
- **Open a draft.** Open a `#draft/` link or paste the [draft text](docs/agents.md) into **Safe address**
  or **Payload**. This replaces the current draft. Check the addresses, chains, actions and signature
  collection method before choosing **Review**. An omitted signing line selects **Private via URL**.
  Add `signing link` explicitly for compatibility with older versions. Anyone with the draft can read it.
- **Build transaction** repeats a Safe{Wallet} Transaction Builder batch on each selected Safe.
  Choose **Import JSON**, drop a JSON file into the editor or paste it into **Payload**.
  The info button beside **Payload** opens the format guide. A call given both as `data` and as
  `contractMethod` with its values is refused unless the two match. With **Safe API** selected, you can
  also paste a Safe{Wallet} transaction link.
- **Reuse calls from a signing link.** Select the destination Safes, choose **Build transaction**
  and paste the link into **Payload**. The builder imports one shared set of calls and leaves the
  original signatures, nonces and draft behind. Review the calls for the new targets. To reuse
  a protected link, choose **Private via URL** and enter the original access code. The new link
  gets its own code.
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
bun run build         # dist/safe-sync.html, its sha256 and dist/llms.txt
bun run dev           # build and serve on http://localhost:5173
bun run screenshots   # retake the screenshots above (needs Chrome)
bun scripts/benchmark.ts 5  # time signed links on 14 local chains (needs anvil and CHROME)
```

The benchmark opens a fresh Chrome context for each run. It measures navigation until all 14
signature counts and the verified call summary are in the DOM, then the time to toggle the signature
field through layout. It uses local Safe contracts and a local ABI fixture. Compare medians on the
same machine with the same browser.

`src/safe.ts` is the core: finding Safes, owner sync, hashing, simulation and the link format.
`src/service.ts` is the Safe service client, `src/sharing.ts` handles signed links and on-chain approvals,
`src/private.ts` handles optional access codes and encryption, and `src/app.ts` is the UI.

The v3 encoder compares up to eight raw DEFLATE streams in a fixed order. It tries calldata with
and without ABI padding and Safe address substitution. Both compressors are pinned and bundled
in the HTML. Larger inputs keep the single-pass path and the normal link limits.

For a single reviewed transaction under 64 KiB, `src/compact.ts` also tries v4. Equal-width
MultiSend calls or ABI `bytes[]` elements can share constant columns and store differences between
calls. For a final `bytes[]` after up to three fixed words, the encoder can omit offsets, lengths
and padding if rebuilding them gives back the exact calldata. `src/operands.ts`
reversibly groups possible bytecode operands, including literal values and false matches. This
requires no contract code, ABI or lookup. A four-byte checksum catches accidental corruption.
Before using a shorter encoding, the app decodes it and compares every transaction field, the
creation time, signing method and full batch key. Existing links from v1 through v3 still open.

For one transaction with 4,096 to 65,535 calldata bytes, Review can start two local workers
during the Safe checks. They run the v3 and v4 trials in parallel using the same bundled code.
The page checks the results in a fixed order. If workers are unavailable, busy, still starting
or fail, the page runs the same trials itself. Idle workers stop after a minute.

Near the message limit, restoring row numbers can cost more than compression saves. Plain links
compare complete URLs. Before creating an access code, Safe Sync keeps the previous encoding if
the shorter batch could produce a longer signed link on this host. Existing protected links keep
their exact committed bytes. `bun test test/compact.test.ts test/arrays.test.ts test/compression.test.ts test/private.test.ts`
checks fixed examples, byte limits, reversibility and the signing thresholds for switching formats.

## Host it

Serve the self-contained app at `/` and the agent guide at `/llms.txt` on any HTTPS host. Wallets
don't inject on `file://`. This repo deploys to Vercel from `main` and serves `dist/` exactly as
committed. Rebuild and commit `dist` with each change so the live HTML matches the sha256 the build
prints. Keep Safe API keys out of the build. Users paste their own in Settings.
